from pathlib import Path
from typing import Any, Dict, List
import re
import subprocess

from app.core.config import get_settings


class VisionService:
    """Computer vision service using OpenCV (when installed) and FFmpeg scene detection."""

    def __init__(self) -> None:
        self.settings = get_settings()

    def is_opencv_available(self) -> bool:
        try:
            import cv2  # noqa: F401
            return True
        except Exception:
            return False

    def detect_faces_and_focus(self, video_path: Path, sample_count: int = 8) -> Dict[str, Any]:
        return self.detect_faces_for_range(video_path, start_time=0.0, end_time=None, max_samples=sample_count)

    def detect_faces_for_range(
        self,
        video_path: Path,
        start_time: float = 0.0,
        end_time: float | None = None,
        max_samples: int = 24,
    ) -> Dict[str, Any]:
        """
        Detects faces across sampled frames within [start_time, end_time] using OpenCV Haar cascades.
        Applies headroom bias and temporal smoothing to produce stable horizontal crop keyframes.
        """
        if not self.is_opencv_available():
            return {
                "available": False,
                "method": "center_fallback",
                "message": "OpenCV is not installed in this environment. Using centered framing with manual crop controls.",
                "focusX": 0.5,
                "focusY": 0.42,
                "faces_detected": 0,
                "keyframes": [],
            }

        import cv2

        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            return {
                "available": False,
                "method": "center_fallback",
                "message": "Unable to open video for face analysis.",
                "focusX": 0.5,
                "focusY": 0.42,
                "faces_detected": 0,
                "keyframes": [],
            }

        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1920)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 1080)

        start_frame = max(0, int(start_time * fps))
        end_frame = total_frames if end_time is None else min(total_frames, max(start_frame + 1, int(end_time * fps)))
        span_frames = max(1, end_frame - start_frame)

        cascade_dir = getattr(getattr(cv2, "data", None), "haarcascades", None)
        cascade_cls = getattr(cv2, "CascadeClassifier", None) or getattr(getattr(cv2, "objdetect", None), "CascadeClassifier", None)
        if not cascade_dir or not cascade_cls:
            cap.release()
            return {
                "available": False,
                "method": "center_fallback",
                "message": "OpenCV Haar cascade classifier unavailable in this build; using centered framing with manual crop controls.",
                "focusX": 0.5,
                "focusY": 0.42,
                "faces_detected": 0,
                "keyframes": [],
            }

        cascade_path = Path(cascade_dir) / "haarcascade_frontalface_default.xml"
        face_cascade = cascade_cls(str(cascade_path))

        raw_keyframes: List[Dict[str, Any]] = []
        step = max(1, span_frames // max(1, max_samples))
        prev_x = 0.5

        for idx in range(start_frame, end_frame, step):
            cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            faces = face_cascade.detectMultiScale(gray, scaleFactor=1.12, minNeighbors=5, minSize=(36, 36))
            if len(faces) > 0:
                # Prefer large face closest to previous speaker position for continuity
                def _score_face(f):
                    fx, fy, fw, fh = f
                    cx = (fx + fw / 2.0) / max(1, width)
                    area = (fw * fh) / max(1, width * height)
                    dist_penalty = abs(cx - prev_x) * 0.15
                    return area - dist_penalty

                fx, fy, fw, fh = max(faces, key=_score_face)
                cx = max(0.15, min(0.85, (fx + fw / 2.0) / max(1, width)))
                # Bias Y slightly upward for proper headroom
                cy = max(0.2, min(0.65, (fy + fh * 0.4) / max(1, height)))
                # Smooth sudden jumps
                if abs(cx - prev_x) < 0.04:
                    cx = prev_x
                else:
                    cx = round(prev_x * 0.35 + cx * 0.65, 4)
                prev_x = cx
                raw_keyframes.append({
                    "time": round((idx - start_frame) / max(1.0, fps), 2),
                    "focusX": round(cx, 4),
                    "focusY": round(cy, 4),
                    "faceCount": int(len(faces)),
                })

        cap.release()

        if not raw_keyframes:
            return {
                "available": True,
                "method": "opencv_center_fallback",
                "message": "No frontal faces detected in sampled frames; centered framing selected.",
                "focusX": 0.5,
                "focusY": 0.42,
                "faces_detected": 0,
                "keyframes": [],
            }

        avg_x = round(sum(k["focusX"] for k in raw_keyframes) / len(raw_keyframes), 4)
        avg_y = round(sum(k["focusY"] for k in raw_keyframes) / len(raw_keyframes), 4)
        return {
            "available": True,
            "method": "opencv_face_tracking",
            "message": f"Tracked subject across {len(raw_keyframes)} sampled frames.",
            "focusX": avg_x,
            "focusY": avg_y,
            "faces_detected": len(raw_keyframes),
            "keyframes": raw_keyframes,
        }

    def detect_scenes(self, video_path: Path, threshold: float = 0.35) -> List[float]:
        ffmpeg = self.settings.resolve_ffmpeg()
        if not ffmpeg:
            return []
        cmd = [
            ffmpeg, "-hide_banner",
            "-i", str(video_path),
            "-filter:v", f"select='gt(scene,{threshold})',showinfo",
            "-f", "null", "-",
        ]
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
        timestamps: List[float] = []
        for line in proc.stderr.splitlines():
            m = re.search(r"pts_time:([0-9.]+)", line)
            if m:
                timestamps.append(round(float(m.group(1)), 2))
        return timestamps


vision_service = VisionService()
