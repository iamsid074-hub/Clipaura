import json
import math
import os
import re
import subprocess
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import get_settings


class FFmpegError(RuntimeError):
    pass


ASPECT_RATIO_TARGETS: Dict[str, Tuple[int, int]] = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
    "4:5": (1080, 1350),
    "4:3": (1440, 1080),
}

RESOLUTION_HEIGHTS: Dict[str, int] = {
    "720p": 720,
    "1080p": 1080,
    "1440p": 1440,
    "4k": 2160,
}


class FFmpegService:
    def __init__(self) -> None:
        self.settings = get_settings()

    def _ffmpeg(self) -> str:
        exe = self.settings.resolve_ffmpeg()
        if not exe:
            raise FFmpegError("FFmpeg binary not found. Install FFmpeg or imageio-ffmpeg.")
        return exe

    def _ffprobe(self) -> Optional[str]:
        return self.settings.resolve_ffprobe()

    def _run(self, cmd: List[str], check: bool = True) -> subprocess.CompletedProcess:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if check and proc.returncode != 0:
            raise FFmpegError(f"Command failed ({proc.returncode}): {' '.join(cmd[:6])}\n{proc.stderr[-1000:]}")
        return proc

    def probe_video(self, video_path: Path) -> Dict[str, Any]:
        ffprobe = self._ffprobe()
        if ffprobe:
            cmd = [
                ffprobe,
                "-v", "quiet",
                "-print_format", "json",
                "-show_format",
                "-show_streams",
                str(video_path),
            ]
            proc = self._run(cmd, check=False)
            if proc.returncode == 0 and proc.stdout.strip():
                data = json.loads(proc.stdout)
                fmt = data.get("format", {})
                streams = data.get("streams", [])
                v_stream = next((s for s in streams if s.get("codec_type") == "video"), {})
                a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
                fps = 30.0
                r_fps = v_stream.get("r_frame_rate") or v_stream.get("avg_frame_rate") or "30/1"
                if "/" in r_fps:
                    n, d = r_fps.split("/", 1)
                    if float(d) > 0:
                        fps = round(float(n) / float(d), 2)
                return {
                    "duration_seconds": float(fmt.get("duration") or v_stream.get("duration") or 0.0),
                    "width": int(v_stream.get("width") or 0),
                    "height": int(v_stream.get("height") or 0),
                    "fps": fps,
                    "video_codec": v_stream.get("codec_name"),
                    "audio_codec": a_stream.get("codec_name") if a_stream else None,
                    "bitrate": int(fmt.get("bit_rate") or 0),
                    "has_audio": a_stream is not None,
                    "sample_rate": int(a_stream.get("sample_rate") or 44100) if a_stream else 0,
                    "channels": int(a_stream.get("channels") or 2) if a_stream else 0,
                    "raw_probe": data,
                }

        # Fallback: parse `ffmpeg -i <video_path>`
        ffmpeg = self._ffmpeg()
        proc = self._run([ffmpeg, "-hide_banner", "-i", str(video_path)], check=False)
        stderr = proc.stderr

        duration = 0.0
        m_dur = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", stderr)
        if m_dur:
            h, m, s = float(m_dur.group(1)), float(m_dur.group(2)), float(m_dur.group(3))
            duration = round(h * 3600 + m * 60 + s, 3)

        bitrate = 0
        m_br = re.search(r"bitrate:\s*(\d+)\s*kb/s", stderr)
        if m_br:
            bitrate = int(m_br.group(1)) * 1000

        width, height, fps, v_codec = 0, 0, 30.0, None
        m_vid = re.search(r"Stream #.*Video:\s*([a-zA-Z0-9_]+).*?,\s*(\d{2,5})x(\d{2,5})", stderr)
        if m_vid:
            v_codec = m_vid.group(1)
            width = int(m_vid.group(2))
            height = int(m_vid.group(3))
        m_fps = re.search(r"(\d+(?:\.\d+)?)\s*fps", stderr)
        if m_fps:
            fps = float(m_fps.group(1))

        m_aud = re.search(r"Stream #.*Audio:\s*([a-zA-Z0-9_]+).*?(\d+)\s*Hz", stderr)
        has_audio = m_aud is not None
        a_codec = m_aud.group(1) if m_aud else None
        sample_rate = int(m_aud.group(2)) if m_aud else 0

        return {
            "duration_seconds": duration,
            "width": width,
            "height": height,
            "fps": fps,
            "video_codec": v_codec,
            "audio_codec": a_codec,
            "bitrate": bitrate,
            "has_audio": has_audio,
            "sample_rate": sample_rate,
            "channels": 2 if has_audio else 0,
            "raw_probe": {"stderr_parsed": True},
        }

    def generate_thumbnail(self, video_path: Path, output_path: Path, timestamp: float = 1.0) -> Path:
        ffmpeg = self._ffmpeg()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        cmd = [
            ffmpeg, "-y",
            "-ss", f"{max(0.0, timestamp):.3f}",
            "-i", str(video_path),
            "-vframes", "1",
            "-vf", "scale='min(1280,iw)':-2",
            "-q:v", "2",
            str(output_path),
        ]
        self._run(cmd)
        return output_path

    def extract_frames(self, video_path: Path, out_dir: Path, timestamps: List[float]) -> List[Path]:
        out_dir.mkdir(parents=True, exist_ok=True)
        paths: List[Path] = []
        for idx, ts in enumerate(timestamps):
            out = out_dir / f"frame_{idx:02d}.jpg"
            self.generate_thumbnail(video_path, out, timestamp=ts)
            paths.append(out)
        return paths

    def extract_audio(self, video_path: Path, output_path: Path) -> Path:
        ffmpeg = self._ffmpeg()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        cmd = [
            ffmpeg, "-y",
            "-i", str(video_path),
            "-vn",
            "-acodec", "libmp3lame" if output_path.suffix == ".mp3" else "pcm_s16le",
            "-ar", "16000",
            "-ac", "1",
            str(output_path),
        ]
        self._run(cmd)
        return output_path

    def split_audio_chunks(self, audio_path: Path, out_dir: Path, chunk_seconds: int = 480) -> List[Tuple[Path, float]]:
        """Splits an audio file into fixed-duration chunks so transcription never exceeds model output limits."""
        ffmpeg = self._ffmpeg()
        out_dir.mkdir(parents=True, exist_ok=True)
        for old in out_dir.glob("chunk_*.mp3"):
            old.unlink(missing_ok=True)
        pattern = str(out_dir / "chunk_%03d.mp3")
        cmd = [
            ffmpeg, "-y",
            "-i", str(audio_path),
            "-f", "segment",
            "-segment_time", str(chunk_seconds),
            "-c", "copy",
            pattern,
        ]
        self._run(cmd)
        chunks = sorted(out_dir.glob("chunk_*.mp3"))
        return [(p, float(idx * chunk_seconds)) for idx, p in enumerate(chunks)]

    def detect_silences(self, video_path: Path, noise_db: float = -35.0, min_duration: float = 0.7) -> List[Dict[str, float]]:
        ffmpeg = self._ffmpeg()
        cmd = [
            ffmpeg, "-hide_banner",
            "-i", str(video_path),
            "-af", f"silencedetect=noise={noise_db}dB:d={min_duration}",
            "-f", "null", "-",
        ]
        proc = self._run(cmd, check=False)
        silences: List[Dict[str, float]] = []
        current_start: Optional[float] = None
        for line in proc.stderr.splitlines():
            m_start = re.search(r"silence_start:\s*([0-9.]+)", line)
            if m_start:
                current_start = float(m_start.group(1))
            m_end = re.search(r"silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)", line)
            if m_end and current_start is not None:
                silences.append({
                    "start": round(current_start, 3),
                    "end": round(float(m_end.group(1)), 3),
                    "duration": round(float(m_end.group(2)), 3),
                })
                current_start = None
        return silences

    def _aspect_crop_filter(
        self,
        aspect_ratio: str,
        target_w: int,
        target_h: int,
        focus_x: float = 0.5,
        focus_y: float = 0.42,
        keyframes: Optional[List[Dict[str, Any]]] = None,
    ) -> str:
        # focus_x and focus_y are normalized [0.0, 1.0]
        fx = max(0.0, min(1.0, focus_x))
        fy = max(0.0, min(1.0, focus_y))
        ratio_expr = f"{target_w}/{target_h}"
        crop_w = f"if(gt(iw/ih\\,{ratio_expr})\\,trunc(ih*{ratio_expr}/2)*2\\,iw)"
        crop_h = f"if(gt(iw/ih\\,{ratio_expr})\\,ih\\,trunc(iw/({ratio_expr})/2)*2)"

        if keyframes and len(keyframes) >= 2:
            pts = sorted(keyframes, key=lambda k: float(k.get("time", 0.0)))[:10]
            expr = f"{max(0.0, min(1.0, float(pts[-1].get('focusX', fx)))):.3f}"
            for i in range(len(pts) - 2, -1, -1):
                t0 = float(pts[i].get("time", 0.0))
                t1 = max(t0 + 0.1, float(pts[i + 1].get("time", t0 + 1.0)))
                x0 = max(0.0, min(1.0, float(pts[i].get("focusX", fx))))
                x1 = max(0.0, min(1.0, float(pts[i + 1].get("focusX", fx))))
                seg_expr = f"({x0:.3f}+({x1 - x0:.3f})*min(1\\,max(0\\,(t-{t0:.2f})/{t1 - t0:.2f})))"
                expr = f"if(lt(t\\,{t1:.2f})\\,{seg_expr}\\,{expr})"
            crop_x = f"trunc((iw-{crop_w})*{expr})"
        else:
            crop_x = f"trunc((iw-{crop_w})*{fx:.4f})"

        crop_y = f"trunc((ih-{crop_h})*{fy:.4f})"
        return f"crop={crop_w}:{crop_h}:{crop_x}:{crop_y},scale={target_w}:{target_h}:flags=bilinear,setsar=1"

    def resolve_dimensions(self, aspect_ratio: str, resolution: str) -> Tuple[int, int]:
        base_h = RESOLUTION_HEIGHTS.get(resolution.lower(), 1080)
        ratios = {
            "9:16": (9, 16),
            "16:9": (16, 9),
            "1:1": (1, 1),
            "4:5": (4, 5),
            "4:3": (4, 3),
        }
        rw, rh = ratios.get(aspect_ratio, (9, 16))
        if rw >= rh:
            # Landscape or square: height = base_h (capped cleanly)
            h = base_h
            w = int(round(h * rw / rh / 2) * 2)
        else:
            # Portrait: width = base_h for 1080x1920 standard (e.g., 1080p -> 1080x1920)
            w = base_h
            h = int(round(w * rh / rw / 2) * 2)
        return w, h

    def cut_clip(
        self,
        source_path: Path,
        output_path: Path,
        start_time: float,
        end_time: float,
        aspect_ratio: str = "9:16",
        focus_x: float = 0.5,
        focus_y: float = 0.42,
        resolution: str = "1080p",
        target_fps: Optional[int] = None,
        keyframes: Optional[List[Dict[str, Any]]] = None,
        caption_segments: Optional[List[Dict[str, Any]]] = None,
        caption_style: Optional[Dict[str, Any]] = None,
    ) -> Path:
        ffmpeg = self._ffmpeg()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        duration = max(0.5, end_time - start_time)
        src_probe = self.probe_video(source_path)
        fps = target_fps or (60 if src_probe.get("fps", 30) >= 50 else 30)
        w, h = self.resolve_dimensions(aspect_ratio, resolution)
        vf = self._aspect_crop_filter(aspect_ratio, w, h, focus_x, focus_y, keyframes=keyframes)
        if caption_segments:
            ass_path = output_path.with_suffix(".ass")
            self.generate_ass_subtitles(
                caption_segments,
                caption_style or {},
                ass_path,
                play_res_x=w,
                play_res_y=h,
                clip_offset=start_time,
            )
            escaped_ass = ass_path.as_posix().replace(":", "\\:")
            vf = f"{vf},ass='{escaped_ass}'"
        cmd = [
            ffmpeg, "-y",
            "-ss", f"{max(0.0, start_time):.3f}",
            "-i", str(source_path),
            "-t", f"{duration:.3f}",
            "-vf", vf,
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-preset", "ultrafast",
            "-threads", "2",
            "-crf", "22",
            "-r", str(fps),
        ]
        if src_probe.get("has_audio", True):
            cmd += ["-af", "aresample=async=1:first_pts=0", "-c:a", "aac", "-b:a", "192k"]
        cmd += ["-movflags", "+faststart", str(output_path)]
        self._run(cmd)
        return output_path

    def validate_rendered_video(
        self,
        video_path: Path,
        expected_width: Optional[int] = None,
        expected_height: Optional[int] = None,
        expected_duration: Optional[float] = None,
        expect_audio: bool = True,
    ) -> Dict[str, Any]:
        if not video_path.exists() or video_path.stat().st_size < 1024:
            raise FFmpegError("Rendered video file is missing or empty.")
        info = self.probe_video(video_path)
        if info.get("width", 0) <= 0 or info.get("height", 0) <= 0:
            raise FFmpegError("Rendered video has invalid dimensions.")
        if expected_width and expected_height:
            if info["width"] != expected_width or info["height"] != expected_height:
                raise FFmpegError(
                    f"Output resolution mismatch: got {info['width']}x{info['height']}, expected {expected_width}x{expected_height}."
                )
        if expected_duration and expected_duration > 1.0:
            if abs(info.get("duration_seconds", 0) - expected_duration) > max(2.0, expected_duration * 0.2):
                raise FFmpegError(
                    f"Output duration mismatch: got {info.get('duration_seconds')}s, expected ~{expected_duration:.1f}s."
                )
        if expect_audio and not info.get("has_audio", False):
            raise FFmpegError("Rendered video is missing its audio stream.")
        return info

    def _hex_to_ass_color(self, hex_color: str, alpha_override: Optional[int] = None) -> str:
        c = (hex_color or "#FFFFFF").strip()
        if c.startswith("rgba"):
            m = re.findall(r"[\d.]+", c)
            if len(m) >= 4:
                r, g, b, a = int(float(m[0])), int(float(m[1])), int(float(m[2])), float(m[3])
                ass_a = int((1.0 - max(0.0, min(1.0, a))) * 255)
                return f"&H{ass_a:02X}{b:02X}{g:02X}{r:02X}"
        c = c.lstrip("#")
        if len(c) == 6:
            r, g, b = int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)
            a = alpha_override if alpha_override is not None else 0
            return f"&H{a:02X}{b:02X}{g:02X}{r:02X}"
        return "&H00FFFFFF"

    def _ass_timestamp(self, seconds: float) -> str:
        seconds = max(0.0, seconds)
        h = int(seconds // 3600)
        m = int((seconds % 3600) // 60)
        s = int(seconds % 60)
        cs = int(round((seconds - math.floor(seconds)) * 100))
        if cs >= 100:
            cs = 99
        return f"{h}:{m:02d}:{s:02d}.{cs:02d}"

    def generate_ass_subtitles(
        self,
        segments: List[Dict[str, Any]],
        style_config: Dict[str, Any],
        output_path: Path,
        play_res_x: int = 1080,
        play_res_y: int = 1920,
        clip_offset: float = 0.0,
    ) -> Path:
        font_family = style_config.get("fontFamily", "Arial")
        font_size = int(style_config.get("fontSize", 58 if play_res_y > play_res_x else 42))
        primary_col = self._hex_to_ass_color(style_config.get("textColor", "#FFFFFF"))
        highlight_col = self._hex_to_ass_color(style_config.get("highlightColor", "#3B82F6"))
        outline_col = self._hex_to_ass_color(style_config.get("strokeColor", "#000000"))
        back_col = self._hex_to_ass_color(style_config.get("backgroundColor", "rgba(0,0,0,0.4)"))
        outline_w = int(style_config.get("strokeWidth", 3))
        pos = style_config.get("position", "bottom")
        alignment = {"top": 8, "center": 5, "bottom": 2}.get(pos, 2)
        is_vertical = play_res_y > play_res_x
        margin_v = (220 if is_vertical else 140) if pos == "bottom" else (140 if pos == "top" else 20)
        uppercase = bool(style_config.get("uppercase", False))
        use_translated = bool(style_config.get("useTranslated", False))

        # Auto-select Devanagari-capable font on Windows/Linux when Hindi text is present
        sample_texts = " ".join(
            str((s.get("translated_text") if use_translated and s.get("translated_text") else s.get("text")) or "")
            for s in segments[:25]
        )
        if re.search(r"[\u0900-\u097F]", sample_texts):
            font_family = "Nirmala UI"

        header = (
            "[Script Info]\n"
            "ScriptType: v4.00+\n"
            f"PlayResX: {play_res_x}\n"
            f"PlayResY: {play_res_y}\n"
            "ScaledBorderAndShadow: yes\n\n"
            "[V4+ Styles]\n"
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
            f"Style: Default,{font_family},{font_size},{primary_col},{highlight_col},{outline_col},{back_col},-1,0,0,0,100,100,0,0,1,{outline_w},1,{alignment},60,60,{margin_v},1\n\n"
            "[Events]\n"
            "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
        )

        lines: List[str] = [header]
        for seg in segments:
            s_t = float(seg.get("start_time", 0)) - clip_offset
            e_t = float(seg.get("end_time", 0)) - clip_offset
            if e_t <= 0 or s_t >= 3600:
                continue
            s_t = max(0.0, s_t)
            raw_text = seg.get("translated_text") if (use_translated and seg.get("translated_text")) else seg.get("text", "")
            text = str(raw_text or "").strip()
            if not text:
                continue
            if uppercase:
                text = text.upper()

            # Split long segments into short 4-word subtitle chunks so text never covers the video
            tokens = text.split()
            if len(tokens) <= 5:
                lines.append(
                    f"Dialogue: 0,{self._ass_timestamp(s_t)},{self._ass_timestamp(e_t)},Default,,0,0,0,,{text.replace(chr(10), ' ')}"
                )
            else:
                chunk_size = 4
                num_chunks = math.ceil(len(tokens) / chunk_size)
                dur = max(0.4, e_t - s_t)
                step = dur / num_chunks
                for c_idx in range(num_chunks):
                    c_words = " ".join(tokens[c_idx * chunk_size : (c_idx + 1) * chunk_size])
                    cs = s_t + c_idx * step
                    ce = min(e_t, s_t + (c_idx + 1) * step)
                    if c_words and ce > cs:
                        lines.append(
                            f"Dialogue: 0,{self._ass_timestamp(cs)},{self._ass_timestamp(ce)},Default,,0,0,0,,{c_words}"
                        )

        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text("\n".join(lines), encoding="utf-8")
        return output_path

    def render_edl(
        self,
        source_path: Path,
        output_path: Path,
        edl: Dict[str, Any],
        enhancements: Dict[str, Any],
        reframe_config: Dict[str, Any],
        export_settings: Dict[str, Any],
        caption_segments: Optional[List[Dict[str, Any]]] = None,
        caption_style: Optional[Dict[str, Any]] = None,
        has_audio: bool = True,
    ) -> Path:
        ffmpeg = self._ffmpeg()
        output_path.parent.mkdir(parents=True, exist_ok=True)

        aspect_ratio = export_settings.get("aspect_ratio") or reframe_config.get("aspectRatio") or edl.get("aspectRatio") or "9:16"
        resolution = export_settings.get("resolution") or "1080p"
        fps = int(export_settings.get("fps") or 30)
        codec_choice = (export_settings.get("codec") or "h264").lower()
        bitrate = export_settings.get("bitrate")
        watermark = bool(export_settings.get("watermark", False))
        w, h = self.resolve_dimensions(aspect_ratio, resolution)

        # Determine timeline video segments from EDL
        tracks = edl.get("tracks", {})
        video_clips = tracks.get("video", [])
        if not video_clips:
            start_t = float(edl.get("startTime", 0.0))
            end_t = float(edl.get("endTime", 0.0))
            video_clips = [{
                "sourceStart": start_t,
                "sourceEnd": end_t if end_t > start_t else None,
                "speed": float(edl.get("speed", 1.0)),
            }]

        props = edl.get("properties", {})
        color = props.get("color", {})
        brightness = float(color.get("brightness", 0.0))
        contrast = float(color.get("contrast", 1.0))
        saturation = float(color.get("saturation", 1.0))
        exposure = float(color.get("exposure", 0.0))
        blur = float(props.get("blur", 0.0))
        rotation = int(props.get("rotation", 0)) % 360
        flip_h = bool(props.get("flipH", False))
        flip_v = bool(props.get("flipV", False))
        opacity = float(props.get("opacity", 1.0))
        fade_in = float(props.get("fadeIn", 0.0))
        fade_out = float(props.get("fadeOut", 0.0))

        focus_x = float(reframe_config.get("focusX", 0.5))
        focus_y = float(reframe_config.get("focusY", 0.42))
        zoom = float(reframe_config.get("zoom", 1.0))
        keyframes = reframe_config.get("keyframes") if isinstance(reframe_config.get("keyframes"), list) else None

        audio_props = props.get("audio", {})
        volume = float(audio_props.get("volume", 1.0))
        audio_fade_in = float(audio_props.get("fadeIn", 0.0))
        audio_fade_out = float(audio_props.get("fadeOut", 0.0))

        # Apply enhancement adjustments
        if enhancements.get("brightnessBoost"):
            brightness += 0.06
        if enhancements.get("lowLightEnhance"):
            brightness += 0.08
            contrast += 0.08
        if enhancements.get("colorCorrection"):
            contrast = max(contrast, 1.06)
            saturation = max(saturation, 1.08)

        # Build common video post-filter chain
        vf_parts: List[str] = []

        # Manual crop override if specified
        crop = props.get("crop")
        if crop and isinstance(crop, dict) and crop.get("width") and crop.get("height"):
            cw = max(0.1, min(1.0, float(crop["width"])))
            ch = max(0.1, min(1.0, float(crop["height"])))
            cx = max(0.0, min(1.0 - cw, float(crop.get("x", 0.0))))
            cy = max(0.0, min(1.0 - ch, float(crop.get("y", 0.0))))
            vf_parts.append(f"crop=trunc(iw*{cw:.4f}/2)*2:trunc(ih*{ch:.4f}/2)*2:trunc(iw*{cx:.4f}):trunc(ih*{cy:.4f})")

        # Reframe + zoom
        if zoom > 1.01:
            z = min(3.0, zoom)
            vf_parts.append(f"crop=trunc(iw/{z:.3f}/2)*2:trunc(ih/{z:.3f}/2)*2:trunc((iw-iw/{z:.3f})*{focus_x:.4f}):trunc((ih-ih/{z:.3f})*{focus_y:.4f})")
        vf_parts.append(self._aspect_crop_filter(aspect_ratio, w, h, focus_x, focus_y, keyframes=keyframes))

        if flip_h:
            vf_parts.append("hflip")
        if flip_v:
            vf_parts.append("vflip")
        if rotation == 90:
            vf_parts.append("transpose=1")
        elif rotation == 180:
            vf_parts.append("transpose=2,transpose=2")
        elif rotation == 270:
            vf_parts.append("transpose=2")

        effective_brightness = max(-1.0, min(1.0, brightness + exposure * 0.25))
        if abs(effective_brightness) > 0.005 or abs(contrast - 1.0) > 0.005 or abs(saturation - 1.0) > 0.005:
            vf_parts.append(f"eq=brightness={effective_brightness:.3f}:contrast={contrast:.3f}:saturation={saturation:.3f}")

        if blur > 0.1:
            vf_parts.append(f"boxblur={min(10, int(blur))}:1")

        if opacity < 0.99:
            vf_parts.append(f"colorchannelmixer=aa={max(0.05, opacity):.2f}")

        # Text overlays from EDL
        text_items = tracks.get("text", [])
        for txt in text_items:
            content = str(txt.get("text", "")).replace("'", "\\'").replace(":", "\\:")
            if not content:
                continue
            t_start = float(txt.get("start", 0.0))
            t_end = float(txt.get("end", 5.0))
            tx = int(float(txt.get("x", 0.5)) * w)
            ty = int(float(txt.get("y", 0.2)) * h)
            t_size = int(txt.get("fontSize", 44))
            t_col = txt.get("color", "#FFFFFF")
            vf_parts.append(
                f"drawtext=text='{content}':x={tx}-(tw/2):y={ty}-(th/2):fontsize={t_size}:fontcolor={t_col}:borderw=3:bordercolor=black:enable='between(t,{t_start:.2f},{t_end:.2f})'"
            )

        if watermark:
            vf_parts.append(
                "drawtext=text='CLIPFORGE':x=w-tw-28:y=28:fontsize=26:fontcolor=white@0.75:borderw=2:bordercolor=black@0.6"
            )

        # Burned-in captions
        ass_path: Optional[Path] = None
        if export_settings.get("burnCaptions", True) and caption_segments:
            clip_offset = float(video_clips[0].get("sourceStart", 0.0))
            ass_path = output_path.with_suffix(".ass")
            self.generate_ass_subtitles(
                caption_segments,
                caption_style or {},
                ass_path,
                play_res_x=w,
                play_res_y=h,
                clip_offset=clip_offset,
            )
            escaped_ass = ass_path.as_posix().replace(":", "\\:")
            vf_parts.append(f"ass='{escaped_ass}'")

        # Build filter_complex for multi-segment EDL concatenation
        filter_lines: List[str] = []
        seg_labels_v: List[str] = []
        seg_labels_a: List[str] = []
        total_out_dur = 0.0

        for idx, seg in enumerate(video_clips):
            s_t = max(0.0, float(seg.get("sourceStart", 0.0)))
            e_t = seg.get("sourceEnd")
            spd = max(0.25, min(4.0, float(seg.get("speed", 1.0))))
            trim_expr = f"start={s_t:.3f}" + (f":end={float(e_t):.3f}" if e_t is not None and float(e_t) > s_t else "")
            if e_t is not None and float(e_t) > s_t:
                total_out_dur += (float(e_t) - s_t) / spd
            filter_lines.append(f"[0:v]trim={trim_expr},setpts=(PTS-STARTPTS)/{spd:.4f}[vseg{idx}]")
            seg_labels_v.append(f"[vseg{idx}]")
            if has_audio:
                atempo_chain = self._atempo_filters(spd)
                a_flt = f"[0:a]atrim={trim_expr},asetpts=PTS-STARTPTS"
                if atempo_chain:
                    a_flt += "," + atempo_chain
                a_flt += f"[aseg{idx}]"
                filter_lines.append(a_flt)
                seg_labels_a.append(f"[aseg{idx}]")

        if len(seg_labels_v) > 1:
            concat_inputs = "".join(seg_labels_v)
            filter_lines.append(f"{concat_inputs}concat=n={len(seg_labels_v)}:v=1:a=0[vcat]")
            v_cur = "[vcat]"
            if has_audio and seg_labels_a:
                filter_lines.append(f"{''.join(seg_labels_a)}concat=n={len(seg_labels_a)}:v=0:a=1[acat]")
                a_cur = "[acat]"
            else:
                a_cur = None
        else:
            v_cur = seg_labels_v[0]
            a_cur = seg_labels_a[0] if (has_audio and seg_labels_a) else None

        if fade_in > 0.05:
            vf_parts.append(f"fade=t=in:st=0:d={fade_in:.2f}")
        if fade_out > 0.05 and total_out_dur > fade_out:
            vf_parts.append(f"fade=t=out:st={max(0.0, total_out_dur - fade_out):.2f}:d={fade_out:.2f}")

        filter_lines.append(f"{v_cur}{','.join(vf_parts)}[vout]")

        af_parts: List[str] = ["aresample=async=1:first_pts=0"]
        if a_cur:
            if abs(volume - 1.0) > 0.01:
                af_parts.append(f"volume={max(0.0, min(3.0, volume)):.2f}")
            if enhancements.get("noiseReduction"):
                af_parts.append("afftdn=nf=-25")
            if enhancements.get("voiceEnhance"):
                af_parts.append("highpass=f=90,equalizer=f=3000:width_type=h:width=800:g=3")
            if enhancements.get("audioNormalize"):
                af_parts.append("loudnorm=I=-16:TP=-1.5:LRA=11")
            if audio_fade_in > 0.05:
                af_parts.append(f"afade=t=in:st=0:d={audio_fade_in:.2f}")
            if audio_fade_out > 0.05 and total_out_dur > audio_fade_out:
                af_parts.append(f"afade=t=out:st={max(0.0, total_out_dur - audio_fade_out):.2f}:d={audio_fade_out:.2f}")
            if af_parts:
                filter_lines.append(f"{a_cur}{','.join(af_parts)}[aout]")
                a_map = "[aout]"
            else:
                a_map = a_cur
        else:
            a_map = None

        vcodec = "libx265" if codec_choice in ("h265", "hevc") else "libx264"
        cmd = [
            ffmpeg, "-y",
            "-i", str(source_path),
            "-filter_complex", ";".join(filter_lines),
            "-map", "[vout]",
        ]
        if a_map:
            cmd += ["-map", a_map, "-c:a", "aac", "-b:a", "192k"]
        cmd += ["-c:v", vcodec, "-pix_fmt", "yuv420p", "-preset", "fast", "-r", str(fps)]
        if bitrate:
            cmd += ["-b:v", str(bitrate)]
        else:
            cmd += ["-crf", "20"]
        if output_path.suffix.lower() == ".mp4":
            cmd += ["-movflags", "+faststart"]
        cmd.append(str(output_path))

        try:
            self._run(cmd)
        finally:
            if ass_path and ass_path.exists():
                ass_path.unlink(missing_ok=True)
        return output_path

    def _atempo_filters(self, speed: float) -> str:
        if abs(speed - 1.0) < 0.01:
            return ""
        parts = []
        s = speed
        while s > 2.0:
            parts.append("atempo=2.0")
            s /= 2.0
        while s < 0.5:
            parts.append("atempo=0.5")
            s /= 0.5
        parts.append(f"atempo={s:.3f}")
        return ",".join(parts)

    def create_zip_archive(self, file_paths: List[Path], zip_path: Path) -> Path:
        zip_path.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
            for p in file_paths:
                if p.exists():
                    zf.write(p, arcname=p.name)
        return zip_path


ffmpeg_service = FFmpegService()
