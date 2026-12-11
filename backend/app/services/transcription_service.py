import json
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from app.core.config import get_settings


class TranscriptionUnavailableError(RuntimeError):
    pass


FILLER_WORDS = {"um", "uh", "like", "you know", "actually", "basically", "literally", "sort of", "kind of", "er", "ah"}


class TranscriptionService:
    """
    Provider-abstracted speech transcription service.
    Supports local faster-whisper / openai-whisper when installed, or Gemini Audio API
    when GEMINI_API_KEY is configured. Never fabricates transcripts.
    """

    def __init__(self) -> None:
        self.settings = get_settings()

    def transcribe(
        self,
        audio_path: Path,
        language: str = "auto",
        progress_cb: Optional[Callable[[int, int], None]] = None,
    ) -> Dict[str, Any]:
        pref = self.settings.TRANSCRIPTION_PROVIDER.lower()
        if pref in ("auto", "whisper"):
            res = self._try_local_whisper(audio_path, language)
            if res is not None:
                return res
            if pref == "whisper":
                raise TranscriptionUnavailableError(
                    "Local Whisper is not installed. Install `faster-whisper` or `openai-whisper`, or set TRANSCRIPTION_PROVIDER=gemini with GEMINI_API_KEY."
                )

        if self.settings.gemini_configured:
            return self._transcribe_with_gemini(audio_path, language, progress_cb=progress_cb)

        raise TranscriptionUnavailableError(
            "No transcription provider available. Configure GEMINI_API_KEY in backend/.env or install faster-whisper/openai-whisper locally."
        )

    def _try_local_whisper(self, audio_path: Path, language: str) -> Optional[Dict[str, Any]]:
        lang_arg = None if language in ("auto", "", "hinglish") else language
        # 1. faster-whisper
        try:
            from faster_whisper import WhisperModel
            model = WhisperModel(self.settings.WHISPER_MODEL, device="cpu", compute_type="int8")
            segments_iter, info = model.transcribe(str(audio_path), language=lang_arg, word_timestamps=True)
            segments: List[Dict[str, Any]] = []
            full_parts: List[str] = []
            for idx, seg in enumerate(segments_iter):
                words = [
                    {"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)}
                    for w in (seg.words or [])
                ]
                text = seg.text.strip()
                full_parts.append(text)
                segments.append({
                    "segment_index": idx,
                    "speaker": "Speaker 1",
                    "start_time": round(seg.start, 3),
                    "end_time": round(seg.end, 3),
                    "text": text,
                    "words": words,
                })
            full_text = " ".join(full_parts).strip()
            return {
                "provider": "faster-whisper",
                "language": getattr(info, "language", language or "en"),
                "full_text": full_text,
                "word_count": len(full_text.split()),
                "segments": segments,
            }
        except ImportError:
            pass
        except Exception:
            pass

        # 2. openai-whisper
        try:
            import whisper
            model = whisper.load_model(self.settings.WHISPER_MODEL)
            result = model.transcribe(str(audio_path), language=lang_arg, word_timestamps=True)
            segments = []
            for idx, seg in enumerate(result.get("segments", [])):
                words = [
                    {"word": w.get("word", "").strip(), "start": round(float(w.get("start", 0)), 3), "end": round(float(w.get("end", 0)), 3)}
                    for w in seg.get("words", [])
                ]
                segments.append({
                    "segment_index": idx,
                    "speaker": "Speaker 1",
                    "start_time": round(float(seg["start"]), 3),
                    "end_time": round(float(seg["end"]), 3),
                    "text": seg["text"].strip(),
                    "words": words,
                })
            full_text = result.get("text", "").strip()
            return {
                "provider": "openai-whisper",
                "language": result.get("language", language or "en"),
                "full_text": full_text,
                "word_count": len(full_text.split()),
                "segments": segments,
            }
        except ImportError:
            return None

    def _safe_parse_transcript_json(self, raw_text: str) -> Dict[str, Any]:
        text = (raw_text or "").strip()
        if text.startswith("```"):
            text = re.sub(r"^```(?:json)?\s*", "", text)
            text = re.sub(r"\s*```$", "", text)
        try:
            parsed = json.loads(text)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass

        # Salvage complete segment objects if Gemini output was truncated near the token limit
        lang_m = re.search(r'"language"\s*:\s*"([^"]+)"', text)
        lang_val = lang_m.group(1) if lang_m else "en"
        recovered: List[Dict[str, Any]] = []
        for m in re.finditer(r'\{[^{}]*"start_time"\s*:\s*([0-9.]+)[^{}]*"end_time"\s*:\s*([0-9.]+)[^{}]*"text"\s*:\s*"((?:\\.|[^"\\])*)"[^{}]*\}', text):
            sp_m = re.search(r'"speaker"\s*:\s*"([^"]*)"', m.group(0))
            try:
                seg_text = json.loads(f'"{m.group(3)}"')
            except Exception:
                seg_text = m.group(3)
            recovered.append({
                "speaker": sp_m.group(1) if sp_m else "Speaker 1",
                "start_time": float(m.group(1)),
                "end_time": float(m.group(2)),
                "text": seg_text,
            })
        return {"language": lang_val, "segments": recovered}

    def _transcribe_single_chunk_gemini(self, client, chunk_path: Path, language: str) -> tuple[Dict[str, Any], str]:
        from google.genai import types
        from google.genai.errors import APIError

        uploaded = client.files.upload(file=str(chunk_path))
        lang_hint = (
            "Hinglish (Romanized Hindi-English mix)" if language == "hinglish"
            else ("Hindi" if language == "hi" else ("English" if language == "en" else "the spoken language"))
        )
        prompt = (
            f"Transcribe the speech in this audio accurately in {lang_hint} with speaker labels and precise timestamps. "
            "Keep segments concise (1-2 sentences each) and escape any quotes properly. "
            "Return ONLY valid JSON matching this schema:\n"
            '{"language":"en","segments":[{"speaker":"Speaker 1","start_time":0.0,"end_time":4.2,"text":"..."}]}'
        )
        candidates = []
        for m in [
            self.settings.GEMINI_MODEL,
            "gemini-2.5-flash",
            "gemini-2.5-flash-lite",
            "gemini-3.5-flash-lite",
            "gemini-3.5-flash",
            "gemini-3.6-flash",
        ]:
            if m and m not in candidates:
                candidates.append(m)

        data: Dict[str, Any] = {}
        used_model = self.settings.GEMINI_MODEL
        try:
            last_err = None
            for attempt in range(2):
                for model_name in candidates:
                    try:
                        resp = client.models.generate_content(
                            model=model_name,
                            contents=[uploaded, prompt],
                            config=types.GenerateContentConfig(response_mime_type="application/json"),
                        )
                        data = self._safe_parse_transcript_json(resp.text or "{}")
                        used_model = model_name
                        last_err = None
                        break
                    except APIError as exc:
                        last_err = exc
                        if getattr(exc, "code", None) in (404, 429, 500, 503):
                            continue
                        raise TranscriptionUnavailableError(f"Gemini transcription error: {exc}")
                if last_err is None:
                    break
                if attempt == 0:
                    time.sleep(3)
            if last_err is not None:
                raise TranscriptionUnavailableError(f"Gemini transcription temporarily unavailable: {last_err}")
        finally:
            try:
                client.files.delete(name=uploaded.name)
            except Exception:
                pass
        return data, used_model

    def _transcribe_with_gemini(
        self,
        audio_path: Path,
        language: str,
        progress_cb: Optional[Callable[[int, int], None]] = None,
    ) -> Dict[str, Any]:
        from google import genai
        from app.services.ffmpeg_service import ffmpeg_service

        client = genai.Client(api_key=self.settings.GEMINI_API_KEY)
        chunk_dir = audio_path.parent / f"{audio_path.stem}_chunks"
        chunks = ffmpeg_service.split_audio_chunks(audio_path, chunk_dir, chunk_seconds=480)
        if not chunks:
            chunks = [(audio_path, 0.0)]

        segments: List[Dict[str, Any]] = []
        full_parts: List[str] = []
        detected_lang = language if language != "auto" else "en"
        used_model = self.settings.GEMINI_MODEL
        seg_idx = 0
        total_chunks = len(chunks)

        try:
            chunk_results: List[tuple[float, Dict[str, Any], str]] = []
            max_workers = min(2, total_chunks)
            with ThreadPoolExecutor(max_workers=max_workers) as pool:
                future_map = {
                    pool.submit(self._transcribe_single_chunk_gemini, client, chunk_path, language): offset_sec
                    for chunk_path, offset_sec in chunks
                }
                completed = 0
                for fut in as_completed(future_map):
                    offset_sec = future_map[fut]
                    data, used_model = fut.result()
                    chunk_results.append((offset_sec, data, used_model))
                    completed += 1
                    if progress_cb:
                        try:
                            progress_cb(completed, total_chunks)
                        except Exception:
                            pass

            chunk_results.sort(key=lambda x: x[0])
            for offset_sec, data, model_name in chunk_results:
                used_model = model_name
                if data.get("language"):
                    detected_lang = data["language"]
                for seg in data.get("segments", []):
                    s_t = float(seg.get("start_time", 0.0)) + offset_sec
                    e_t = max(s_t + 0.3, float(seg.get("end_time", s_t + 2.0)) + offset_sec)
                    text = str(seg.get("text", "")).strip()
                    if not text:
                        continue
                    words = self.interpolate_word_timestamps(text, s_t, e_t)
                    full_parts.append(text)
                    segments.append({
                        "segment_index": seg_idx,
                        "speaker": seg.get("speaker", "Speaker 1"),
                        "start_time": round(s_t, 3),
                        "end_time": round(e_t, 3),
                        "text": text,
                        "words": words,
                    })
                    seg_idx += 1
        finally:
            for p, _ in chunks:
                if p != audio_path:
                    p.unlink(missing_ok=True)

        full_text = " ".join(full_parts).strip()
        return {
            "provider": f"gemini:{used_model}",
            "language": detected_lang,
            "full_text": full_text,
            "word_count": len(full_text.split()),
            "segments": segments,
        }

    def interpolate_word_timestamps(self, text: str, start: float, end: float) -> List[Dict[str, Any]]:
        tokens = text.split()
        if not tokens:
            return []
        dur = max(0.2, end - start)
        step = dur / len(tokens)
        return [
            {
                "word": tok,
                "start": round(start + i * step, 3),
                "end": round(start + (i + 1) * step, 3),
            }
            for i, tok in enumerate(tokens)
        ]

    def detect_filler_words(self, segments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        hits: List[Dict[str, Any]] = []
        for seg in segments:
            text_l = seg.get("text", "").lower()
            for fw in FILLER_WORDS:
                if re.search(rf"\b{re.escape(fw)}\b", text_l):
                    hits.append({
                        "segment_index": seg.get("segment_index"),
                        "start_time": seg.get("start_time"),
                        "end_time": seg.get("end_time"),
                        "filler": fw,
                        "text": seg.get("text"),
                    })
        return hits

    def export_srt(self, segments: List[Dict[str, Any]]) -> str:
        def fmt(sec: float) -> str:
            sec = max(0.0, sec)
            h = int(sec // 3600)
            m = int((sec % 3600) // 60)
            s = int(sec % 60)
            ms = int(round((sec - math.floor(sec)) * 1000))
            if ms >= 1000:
                ms = 999
            return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

        blocks = []
        for i, seg in enumerate(segments, start=1):
            blocks.append(f"{i}\n{fmt(float(seg['start_time']))} --> {fmt(float(seg['end_time']))}\n{seg['text'].strip()}")
        return "\n\n".join(blocks) + ("\n" if blocks else "")

    def export_vtt(self, segments: List[Dict[str, Any]]) -> str:
        def fmt(sec: float) -> str:
            sec = max(0.0, sec)
            h = int(sec // 3600)
            m = int((sec % 3600) // 60)
            s = int(sec % 60)
            ms = int(round((sec - math.floor(sec)) * 1000))
            if ms >= 1000:
                ms = 999
            return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"

        blocks = ["WEBVTT", ""]
        for seg in segments:
            blocks.append(f"{fmt(float(seg['start_time']))} --> {fmt(float(seg['end_time']))}\n{seg['text'].strip()}\n")
        return "\n".join(blocks)

    def parse_srt_or_vtt(self, content: str) -> List[Dict[str, Any]]:
        def parse_ts(ts: str) -> float:
            ts = ts.strip().replace(",", ".")
            parts = ts.split(":")
            if len(parts) == 3:
                return float(parts[0]) * 3600 + float(parts[1]) * 60 + float(parts[2])
            if len(parts) == 2:
                return float(parts[0]) * 60 + float(parts[1])
            return 0.0

        clean = content.replace("\r\n", "\n").strip()
        if clean.startswith("WEBVTT"):
            clean = clean.split("\n", 1)[1].strip() if "\n" in clean else ""

        segments: List[Dict[str, Any]] = []
        blocks = re.split(r"\n{2,}", clean)
        idx = 0
        for block in blocks:
            lines = [ln.strip() for ln in block.split("\n") if ln.strip()]
            if not lines:
                continue
            ts_line_idx = next((i for i, ln in enumerate(lines) if "-->" in ln), None)
            if ts_line_idx is None:
                continue
            left, right = lines[ts_line_idx].split("-->", 1)
            right = right.strip().split(" ")[0]
            s_t = parse_ts(left)
            e_t = parse_ts(right)
            text = " ".join(lines[ts_line_idx + 1:]).strip()
            if text:
                segments.append({
                    "segment_index": idx,
                    "speaker": "Speaker 1",
                    "start_time": round(s_t, 3),
                    "end_time": round(max(s_t + 0.2, e_t), 3),
                    "text": text,
                    "words": self.interpolate_word_timestamps(text, s_t, max(s_t + 0.2, e_t)),
                })
                idx += 1
        return segments


transcription_service = TranscriptionService()
