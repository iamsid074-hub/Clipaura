import json
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Dict, List, Optional

from app.core.config import get_settings


class AIProviderUnavailableError(RuntimeError):
    pass


MOMENT_CATEGORIES = [
    "Funny moments",
    "Emotional moments",
    "Educational moments",
    "Interesting opinions",
    "Controversial discussions",
    "Important explanations",
    "Strong reactions",
    "Storytelling",
    "Unexpected moments",
    "Motivational statements",
    "Questions and answers",
    "Gaming highlights",
    "Podcast highlights",
]


class AIService:
    """Provider-abstracted Gemini AI service for viral clipping and content generation."""

    def __init__(self) -> None:
        self.settings = get_settings()

    def _require_gemini(self):
        if not self.settings.gemini_configured:
            raise AIProviderUnavailableError(
                "GEMINI_API_KEY is not configured. Add GEMINI_API_KEY to backend/.env to run real AI analysis."
            )
        from google import genai
        return genai.Client(api_key=self.settings.GEMINI_API_KEY)

    def _generate_json_with_fallback(self, client, contents: Any) -> Dict[str, Any]:
        from google.genai import types
        from google.genai.errors import APIError

        candidates = []
        for m in [
            self.settings.GEMINI_MODEL,
            "gemini-3.5-flash-lite",
            "gemini-3.5-flash",
            "gemini-3.1-flash-lite",
            "gemini-3.6-flash",
        ]:
            if m and m not in candidates:
                candidates.append(m)

        last_err: Optional[Exception] = None
        for attempt in range(2):
            for model_name in candidates:
                try:
                    resp = client.models.generate_content(
                        model=model_name,
                        contents=contents,
                        config=types.GenerateContentConfig(response_mime_type="application/json"),
                    )
                    raw = (resp.text or "{}").strip()
                    if raw.startswith("```"):
                        raw = re.sub(r"^```(?:json)?\s*", "", raw)
                        raw = re.sub(r"\s*```$", "", raw)
                    return json.loads(raw)
                except json.JSONDecodeError as exc:
                    last_err = exc
                    continue
                except APIError as exc:
                    last_err = exc
                    if getattr(exc, "code", None) in (404, 429, 500, 503):
                        continue
                    raise AIProviderUnavailableError(f"Gemini API error: {exc}")
            if attempt == 0:
                time.sleep(3)
        raise AIProviderUnavailableError(f"Gemini API temporarily unavailable across fallback models: {last_err}")

    def analyze_transcript_for_moments(
        self,
        segments: List[Dict[str, Any]],
        duration_seconds: float,
        clip_length: str = "medium",
        min_score: int = 65,
        category: str = "all",
        max_clips: int = 6,
        language: str = "en",
        video_title: str = "",
    ) -> List[Dict[str, Any]]:
        client = self._require_gemini()
        from google.genai import types

        length_ranges = {
            "short": "15 to 30 seconds",
            "medium": "30 to 60 seconds",
            "long": "60 to 120 seconds",
        }
        target_len = length_ranges.get(clip_length, "30 to 60 seconds")

        transcript_lines = [
            f"[{s['start_time']:.2f}s - {s['end_time']:.2f}s] ({s.get('speaker', 'Speaker 1')}): {s['text']}"
            for s in segments
        ]
        transcript_block = "\n".join(transcript_lines[:450])

        ask_count = min(24, max_clips + 4)
        video_context = f"Source Video Title/Topic: {video_title}\n" if video_title else ""
        prompt = f"""You are an expert short-form video editor and viral YouTube Shorts / Reels strategist.
{video_context}Analyze the following timestamped video transcript (total video duration: {duration_seconds:.2f}s).
Identify EXACTLY {ask_count} distinct, non-overlapping, top-tier standalone clip moments ranked from highest viral potential to lowest.

Constraints:
- You MUST return {ask_count} distinct moments spread across the video (or as many non-overlapping segments as fit in {duration_seconds:.2f}s).
- Target clip duration: {target_len} (must lie strictly within 0 to {duration_seconds:.2f} seconds).
- Preferred category filter: {category if category != 'all' else 'any of: ' + ', '.join(MOMENT_CATEGORIES)}.
- Output language for titles/descriptions/tags: {language}.
- TITLE RULES: Study the Source Video Title/Topic AND what actually happens in the clip transcript. Write a punchy, curiosity-driven viral title (max 65 chars) directly tied to the clip's moment and the video's topic. Never write generic or unrelated titles.
- DESCRIPTION & HASHTAGS RULES: Write a 1-2 line viral hook description followed by 6-8 relevant viral #hashtags (always include #Shorts plus topic/game/niche hashtags).
- TAGS RULES: Provide 8-12 high-search-volume YouTube SEO tags (lowercase keywords/phrases, no # symbol) matching the clip and video topic.
- Prioritize the strongest opening hooks, sharpest punchlines, and most complete standalone stories.
- Score honestly from 0-100 based on real content quality; do not exaggerate scores.

Evaluate each candidate across 8 criteria (0-100 each):
1. opening_hook_strength
2. topic_relevance
3. emotional_engagement
4. context_completeness
5. speech_clarity
6. storytelling_value
7. standalone_value
8. ending_quality

Return ONLY valid JSON:
{{
  "moments": [
    {{
      "title": "Punchy viral title tied to clip + video topic (<=65 chars)",
      "description": "1-2 line viral hook description\\n\\n#Shorts #Viral #TopicTag",
      "tags": ["topic keyword", "youtube shorts", "viral clip"],
      "category": "One of the moment categories",
      "start_time": 12.5,
      "end_time": 48.0,
      "overall_score": 84,
      "score_breakdown": {{
        "opening_hook_strength": 88,
        "topic_relevance": 82,
        "emotional_engagement": 80,
        "context_completeness": 86,
        "speech_clarity": 90,
        "storytelling_value": 81,
        "standalone_value": 85,
        "ending_quality": 79
      }},
      "reason": "Specific reason this clip works",
      "suggested_platform": "YouTube Shorts | TikTok | Instagram Reels | LinkedIn",
      "hook_suggestion": "Suggested first-3-second hook text",
      "focus_x": 0.5
    }}
  ]
}}
Note: Set `focus_x` (0.15 to 0.85) to the horizontal position of the main speaker's face in the frame (0.5 = center, <0.5 = left, >0.5 = right).

TRANSCRIPT:
{transcript_block}
"""

        data = self._generate_json_with_fallback(client, prompt)
        raw_moments = data.get("moments", [])

        validated: List[Dict[str, Any]] = []
        for m in raw_moments:
            s_t = max(0.0, float(m.get("start_time", 0.0)))
            e_t = min(duration_seconds if duration_seconds > 0 else float(m.get("end_time", s_t + 30)), float(m.get("end_time", s_t + 30)))
            s_t, e_t, excerpt = self._snap_to_transcript_boundaries(s_t, e_t, segments, duration_seconds)
            if e_t <= s_t + 2.0:
                continue
            score = max(0, min(100, int(m.get("overall_score", 75))))
            tags_list = [str(t).strip().lstrip("#") for t in (m.get("tags") or []) if str(t).strip()][:15]
            score_bd = dict(m.get("score_breakdown") or {})
            if tags_list:
                score_bd["tags"] = tags_list
            validated.append({
                "title": str(m.get("title", "Highlight Clip"))[:200],
                "description": str(m.get("description", "")),
                "tags": tags_list,
                "category": str(m.get("category", "Podcast highlights")),
                "start_time": round(s_t, 2),
                "end_time": round(e_t, 2),
                "duration": round(e_t - s_t, 2),
                "overall_score": score,
                "score_breakdown": score_bd,
                "reason": str(m.get("reason", "")),
                "suggested_platform": str(m.get("suggested_platform", "YouTube Shorts")),
                "hook_suggestion": str(m.get("hook_suggestion", "")),
                "transcript_excerpt": excerpt,
            })
        deduped = self._deduplicate_moments(validated)
        if len(deduped) < max_clips and segments:
            deduped = self._backfill_non_overlapping_moments(
                deduped, segments, duration_seconds, clip_length, max_clips
            )
        return deduped[:max_clips]

    def _backfill_non_overlapping_moments(
        self,
        existing: List[Dict[str, Any]],
        segments: List[Dict[str, Any]],
        duration_seconds: float,
        clip_length: str,
        max_clips: int,
    ) -> List[Dict[str, Any]]:
        target_dur = {"short": 24.0, "medium": 45.0, "long": 75.0}.get(clip_length, 45.0)
        result = list(existing)
        idx = 0
        n = len(segments)
        while len(result) < max_clips and idx < n:
            s_t = float(segments[idx]["start_time"])
            e_t = s_t
            texts: List[str] = []
            j = idx
            while j < n and (float(segments[j]["end_time"]) - s_t) <= target_dur:
                e_t = float(segments[j]["end_time"])
                texts.append(str(segments[j].get("text", "")).strip())
                j += 1
            if e_t <= s_t + 8.0 and j < n:
                e_t = min(duration_seconds or float(segments[j]["end_time"]), float(segments[j]["end_time"]))
                texts.append(str(segments[j].get("text", "")).strip())
                j += 1

            idx = max(idx + 1, j)
            if e_t - s_t < 6.0:
                continue

            overlaps = any(
                max(0.0, min(e_t, ex["end_time"]) - max(s_t, ex["start_time"])) / max(1.0, min(e_t - s_t, ex["duration"])) > 0.35
                for ex in result
            )
            if overlaps:
                continue

            snippet = " ".join(texts).strip()
            title_words = " ".join(snippet.split()[:7]) or f"Highlight {len(result) + 1}"
            result.append({
                "title": title_words[:120],
                "description": snippet[:220],
                "category": "Highlight",
                "start_time": round(s_t, 2),
                "end_time": round(e_t, 2),
                "duration": round(e_t - s_t, 2),
                "overall_score": 78,
                "score_breakdown": {"context_completeness": 82, "speech_clarity": 80},
                "reason": "Complete spoken segment selected to meet requested clip count.",
                "suggested_platform": "YouTube Shorts",
                "hook_suggestion": "",
                "transcript_excerpt": snippet,
            })
        return result

    def _snap_to_transcript_boundaries(
        self,
        start_t: float,
        end_t: float,
        segments: List[Dict[str, Any]],
        max_duration: float,
    ) -> tuple[float, float, str]:
        if not segments:
            return start_t, end_t, ""

        # Collect word-level boundaries if available, else sentence boundaries
        all_words: List[Dict[str, Any]] = []
        for seg in segments:
            if seg.get("words"):
                all_words.extend(seg["words"])

        # Snap start to nearest sentence start within +-3.5s, or nearest word start
        snapped_start = start_t
        best_s_diff = 3.5
        for seg in segments:
            seg_s = float(seg["start_time"])
            if abs(seg_s - start_t) <= best_s_diff:
                best_s_diff = abs(seg_s - start_t)
                snapped_start = seg_s
        if best_s_diff == 3.5 and all_words:
            closest_w = min(all_words, key=lambda w: abs(float(w["start"]) - start_t))
            if abs(float(closest_w["start"]) - start_t) <= 2.5:
                snapped_start = float(closest_w["start"])

        # Snap end to nearest sentence end within +-4.0s, or nearest word end
        snapped_end = end_t
        best_e_diff = 4.0
        for seg in segments:
            seg_e = float(seg["end_time"])
            if abs(seg_e - end_t) <= best_e_diff and seg_e > snapped_start + 3.0:
                best_e_diff = abs(seg_e - end_t)
                snapped_end = seg_e
        if best_e_diff == 4.0 and all_words:
            valid_words = [w for w in all_words if float(w["end"]) > snapped_start + 3.0]
            if valid_words:
                closest_w = min(valid_words, key=lambda w: abs(float(w["end"]) - end_t))
                if abs(float(closest_w["end"]) - end_t) <= 2.5:
                    snapped_end = float(closest_w["end"])

        if max_duration > 0:
            snapped_end = min(max_duration, snapped_end)

        excerpt_parts = [
            str(seg.get("text", "")).strip()
            for seg in segments
            if float(seg["end_time"]) > snapped_start and float(seg["start_time"]) < snapped_end
        ]
        return snapped_start, snapped_end, " ".join(excerpt_parts).strip()

    def _deduplicate_moments(self, moments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        sorted_m = sorted(moments, key=lambda x: x["overall_score"], reverse=True)
        kept: List[Dict[str, Any]] = []
        for cand in sorted_m:
            overlaps = False
            for existing in kept:
                inter = max(0.0, min(cand["end_time"], existing["end_time"]) - max(cand["start_time"], existing["start_time"]))
                min_len = max(1.0, min(cand["duration"], existing["duration"]))
                if inter / min_len > 0.45:
                    overlaps = True
                    break
            if not overlaps:
                kept.append(cand)
        return kept

    def analyze_youtube_url_for_moments(
        self,
        youtube_url: str,
        clip_length: str = "medium",
        min_score: int = 65,
        category: str = "all",
        max_clips: int = 6,
        language: str = "en",
    ) -> List[Dict[str, Any]]:
        client = self._require_gemini()
        from google.genai import types

        length_ranges = {
            "short": "15 to 30 seconds",
            "medium": "30 to 60 seconds",
            "long": "60 to 120 seconds",
        }
        target_len = length_ranges.get(clip_length, "30 to 60 seconds")

        ask_count = min(24, max_clips + 4)
        prompt = f"""You are an expert short-form video editor and content strategist.
Watch and analyze the video at this YouTube link.
First, determine the exact total duration of the video in seconds (`total_duration_seconds`).
Then identify EXACTLY {ask_count} distinct, non-overlapping, top-tier standalone highlight moments strictly within `0` to `total_duration_seconds`.

Constraints:
- You MUST return {ask_count} distinct moments spread across the video.
- Target clip duration: {target_len}.
- Every `start_time` and `end_time` MUST be in seconds and MUST satisfy `0 <= start_time < end_time <= total_duration_seconds`. Never invent timestamps past the end of the video.
- Preferred category filter: {category if category != 'all' else 'any of: ' + ', '.join(MOMENT_CATEGORIES)}.
- Output language for titles/descriptions: {language}.
- Prioritize the strongest hooks and highest-impact moments first.

Evaluate each candidate across 8 criteria (0-100 each):
1. opening_hook_strength
2. topic_relevance
3. emotional_engagement
4. context_completeness
5. speech_clarity
6. storytelling_value
7. standalone_value
8. ending_quality

Return ONLY valid JSON:
{{
  "total_duration_seconds": 575,
  "moments": [
    {{
      "title": "Punchy viral title tied to clip + video topic (<=65 chars)",
      "description": "1-2 line viral hook description\\n\\n#Shorts #Viral #TopicTag",
      "tags": ["topic keyword", "youtube shorts", "viral clip"],
      "category": "One of the moment categories",
      "start_time": 12.5,
      "end_time": 48.0,
      "overall_score": 84,
      "score_breakdown": {{
        "opening_hook_strength": 88,
        "topic_relevance": 82,
        "emotional_engagement": 80,
        "context_completeness": 86,
        "speech_clarity": 90,
        "storytelling_value": 81,
        "standalone_value": 85,
        "ending_quality": 79
      }},
      "reason": "Specific reason this clip works",
      "suggested_platform": "YouTube Shorts | TikTok | Instagram Reels | LinkedIn",
      "hook_suggestion": "Suggested first-3-second hook text",
      "focus_x": 0.5
    }}
  ]
}}
Note: Set `focus_x` (0.15 to 0.85) to the horizontal position of the main speaker's face in the frame (0.5 = center, <0.5 = left, >0.5 = right).
"""
        part = types.Part.from_uri(file_uri=youtube_url, mime_type="video/mp4")
        data = self._generate_json_with_fallback(client, [part, prompt])
        total_dur = float(data.get("total_duration_seconds", 0.0)) if isinstance(data, dict) else 0.0
        raw_moments = data.get("moments", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])

        validated: List[Dict[str, Any]] = []
        for m in raw_moments:
            s_t = max(0.0, float(m.get("start_time", 0.0)))
            e_t = float(m.get("end_time", s_t + 30))
            if total_dur > 5.0:
                if s_t >= total_dur - 2.0:
                    continue
                e_t = min(total_dur, e_t)
            if e_t <= s_t + 2.0:
                continue
            score = max(0, min(100, int(m.get("overall_score", 75))))
            validated.append({
                "title": str(m.get("title", "Highlight Clip"))[:200],
                "description": str(m.get("description", "")),
                "category": str(m.get("category", "Podcast highlights")),
                "start_time": round(s_t, 2),
                "end_time": round(e_t, 2),
                "duration": round(e_t - s_t, 2),
                "overall_score": score,
                "score_breakdown": m.get("score_breakdown", {}),
                "reason": str(m.get("reason", "")),
                "suggested_platform": str(m.get("suggested_platform", "YouTube Shorts")),
                "hook_suggestion": str(m.get("hook_suggestion", "")),
                "focus_x": max(0.15, min(0.85, float(m.get("focus_x", 0.5)))),
                "total_duration_seconds": total_dur,
            })
        return validated[:max_clips]

    def generate_content_assistant(
        self,
        action: str,
        context_text: str,
        platform: str = "YouTube Shorts",
        tone: str = "engaging",
        target_language: str = "en",
    ) -> Dict[str, Any]:
        client = self._require_gemini()
        from google.genai import types

        prompt = f"""You are CLIPFORGE's AI Content Assistant.
Task: {action}
Target platform: {platform}
Tone: {tone}
Language: {target_language}

Source transcript / clip context:
{context_text[:8000]}

Return ONLY valid JSON with:
{{
  "titles": ["5 strong title options"],
  "hooks": ["3 strong opening hook rewrites for the first 3 seconds"],
  "description": "Platform-ready social post description",
  "hashtags": ["#tag1", "#tag2", "#tag3", "#tag4", "#tag5"],
  "thumbnail_text": ["3 short 2-4 word thumbnail text punchlines"],
  "category": "Best fitting content category",
  "recommended_platforms": ["Primary platform", "Secondary platform"],
  "rewritten_captions": "Cleaned/rewritten caption copy if applicable",
  "publishing_note": "Honest platform publishing tip (note: exact optimal time depends on your audience analytics)"
}}
"""
        return self._generate_json_with_fallback(client, prompt)

    def translate_segments(self, segments: List[Dict[str, Any]], target_language: str) -> List[Dict[str, Any]]:
        client = self._require_gemini()
        by_idx: Dict[int, str] = {}
        batch_size = 50
        for start in range(0, len(segments), batch_size):
            batch = segments[start : start + batch_size]
            payload = [{"segment_index": s["segment_index"], "text": s["text"]} for s in batch]
            prompt = (
                f"Translate each subtitle segment text into {target_language}. Preserve meaning and conciseness. "
                "Escape all double quotes properly. "
                "Return ONLY valid JSON: {\"translations\": [{\"segment_index\": 0, \"translated_text\": \"...\"}]}\n\n"
                + json.dumps(payload, ensure_ascii=False)
            )
            data = self._generate_json_with_fallback(client, prompt)
            for item in data.get("translations", []):
                if "segment_index" in item and "translated_text" in item:
                    by_idx[int(item["segment_index"])] = str(item["translated_text"])
        return [
            {**s, "translated_text": by_idx.get(s["segment_index"], s.get("translated_text"))}
            for s in segments
        ]

    def generate_clip_seo(
        self,
        clip_title: str,
        transcript_excerpt: str,
        video_title: str = "",
        language: str = "en",
    ) -> Dict[str, Any]:
        client = self._require_gemini()
        prompt = f"""You are a viral YouTube Shorts & Instagram Reels growth strategist.
Source Video Title/Topic: {video_title or 'Video'}
Current Clip Title: {clip_title}
Clip Transcript:
{transcript_excerpt[:4000]}

Generate a high-CTR viral title, engaging description with viral #hashtags, and high-search-volume SEO tags strictly matching what happens in this clip and the source video's topic.
Language: {language}.
Return ONLY valid JSON:
{{
  "title": "Punchy viral title (<=65 chars) related to the clip & video topic",
  "description": "1-2 line viral hook description\\n\\n#Shorts #Viral #TopicTag1 #TopicTag2 #TopicTag3 #TopicTag4",
  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8", "tag9", "tag10"]
}}"""
        data = self._generate_json_with_fallback(client, prompt)
        tags = [str(t).strip().lstrip("#") for t in (data.get("tags") or []) if str(t).strip()][:15]
        return {
            "title": str(data.get("title") or clip_title)[:200],
            "description": str(data.get("description") or ""),
            "tags": tags,
        }

    def analyze_audio_for_moments(
        self,
        audio_path: Any,
        duration_seconds: float,
        clip_length: str = "medium",
        min_score: int = 65,
        category: str = "all",
        max_clips: int = 6,
        language: str = "en",
        video_title: str = "",
    ) -> List[Dict[str, Any]]:
        """Fast 1-pass viral moment detection directly from compressed audio (no full-video transcript wait)."""
        from pathlib import Path
        from app.services.ffmpeg_service import ffmpeg_service

        client = self._require_gemini()
        audio_p = Path(audio_path)
        length_ranges = {
            "short": "15 to 30 seconds",
            "medium": "30 to 60 seconds",
            "long": "60 to 120 seconds",
        }
        target_len = length_ranges.get(clip_length, "30 to 60 seconds")

        # Split only if > 40 min so each upload stays small & fast
        if duration_seconds > 2400:
            chunk_dir = audio_p.parent / f"{audio_p.stem}_fastchunks"
            chunks = ffmpeg_service.split_audio_chunks(audio_p, chunk_dir, chunk_seconds=1800) or [(audio_p, 0.0)]
        else:
            chunks = [(audio_p, 0.0)]

        per_chunk_ask = max(max_clips, min(10, math.ceil(max_clips / len(chunks)) + 2))
        video_context = f"Source Video Title/Topic: {video_title}\n" if video_title else ""

        def _analyze_chunk(chunk_p: Path, offset_sec: float) -> List[Dict[str, Any]]:
            uploaded = client.files.upload(file=str(chunk_p))
            try:
                chunk_dur = max(60.0, min(1800.0, duration_seconds - offset_sec) if duration_seconds > 0 else 1800.0)
                prompt = f"""You are an expert short-form video editor and viral YouTube Shorts strategist.
{video_context}Listen to this audio (duration ~{chunk_dur:.1f}s) and find the {per_chunk_ask} most viral, engaging, standalone moments.

Constraints:
- Each clip duration MUST be {target_len}, strictly within 0 to {chunk_dur:.1f}s.
- Preferred category: {category if category != 'all' else 'any of: ' + ', '.join(MOMENT_CATEGORIES)}.
- Language for titles/descriptions/tags: {language}.
- TITLE RULES: Write a punchy, curiosity-driven viral title (<=65 chars) tied to the clip's moment and the Source Video Title/Topic.
- DESCRIPTION & HASHTAGS: 1-2 line viral hook + 6-8 relevant #hashtags (include #Shorts).
- TAGS: 8-12 YouTube SEO tags (lowercase, no #).

Return ONLY valid JSON:
{{
  "moments": [
    {{
      "title": "Punchy viral title",
      "description": "1-2 line hook\\n\\n#Shorts #Viral #Topic",
      "tags": ["tag1", "tag2", "tag3"],
      "category": "One of the moment categories",
      "start_time": 12.5,
      "end_time": 48.0,
      "overall_score": 88,
      "reason": "Why this moment hooks viewers",
      "suggested_platform": "YouTube Shorts",
      "hook_suggestion": "Opening hook text",
      "transcript_excerpt": "Key spoken lines from this clip"
    }}
  ]
}}"""
                data = self._generate_json_with_fallback(client, [uploaded, prompt])
                out: List[Dict[str, Any]] = []
                for m in data.get("moments", []):
                    s_t = max(0.0, float(m.get("start_time", 0.0)) + offset_sec)
                    e_t = float(m.get("end_time", s_t + 30.0)) + offset_sec
                    if duration_seconds > 0:
                        e_t = min(duration_seconds, e_t)
                    if e_t <= s_t + 5.0:
                        continue
                    tags_list = [str(t).strip().lstrip("#") for t in (m.get("tags") or []) if str(t).strip()][:15]
                    score = max(0, min(100, int(m.get("overall_score", 82))))
                    out.append({
                        "title": str(m.get("title", "Highlight Clip"))[:200],
                        "description": str(m.get("description", "")),
                        "tags": tags_list,
                        "category": str(m.get("category", "Podcast highlights")),
                        "start_time": round(s_t, 2),
                        "end_time": round(e_t, 2),
                        "duration": round(e_t - s_t, 2),
                        "overall_score": score,
                        "score_breakdown": {"tags": tags_list} if tags_list else {},
                        "reason": str(m.get("reason", "")),
                        "suggested_platform": str(m.get("suggested_platform", "YouTube Shorts")),
                        "hook_suggestion": str(m.get("hook_suggestion", "")),
                        "transcript_excerpt": str(m.get("transcript_excerpt", "")),
                    })
                return out
            finally:
                try:
                    client.files.delete(name=uploaded.name)
                except Exception:
                    pass

        all_moments: List[Dict[str, Any]] = []
        try:
            with ThreadPoolExecutor(max_workers=min(3, len(chunks))) as pool:
                futs = [pool.submit(_analyze_chunk, cp, off) for cp, off in chunks]
                for fut in as_completed(futs):
                    all_moments.extend(fut.result())
        finally:
            for cp, _ in chunks:
                if cp != audio_p:
                    cp.unlink(missing_ok=True)

        all_moments.sort(key=lambda x: x["overall_score"], reverse=True)
        deduped = self._deduplicate_moments(all_moments)
        return deduped[:max_clips]


ai_service = AIService()
