import subprocess
import time
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.db.database import init_db
from app.main import app


@pytest.fixture(scope="module")
def client():
    init_db()
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def sample_video_path(tmp_path_factory) -> Path:
    tmp_dir = tmp_path_factory.mktemp("media")
    out = tmp_dir / "sample_clipforge.mp4"
    ffmpeg = get_settings().resolve_ffmpeg()
    assert ffmpeg, "FFmpeg must be available (system or imageio-ffmpeg)"
    cmd = [
        ffmpeg, "-y",
        "-f", "lavfi", "-i", "testsrc=duration=4:size=640x360:rate=24",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
        "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-shortest",
        str(out),
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    assert proc.returncode == 0, f"Failed generating sample MP4: {proc.stderr}"
    return out


def test_health_and_integrations(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["integrations"]["ffmpeg"]["configured"] is True


def test_truncated_transcript_json_recovery():
    from app.services.transcription_service import transcription_service
    truncated = '{"language":"hi","segments":[{"speaker":"Speaker 1","start_time":1.2,"end_time":4.5,"text":"Hello world"},{"speaker":"Speaker 2","start_time":5.0,"end_time":8.0,"text":"Truncated tail'
    parsed = transcription_service._safe_parse_transcript_json(truncated)
    assert parsed["language"] == "hi"
    assert len(parsed["segments"]) == 1
    assert parsed["segments"][0]["text"] == "Hello world"


def test_full_video_workflow(client: TestClient, sample_video_path: Path):
    # 1. Register user
    email = f"creator_{int(time.time() * 1000)}@clipforge.dev"
    reg = client.post("/api/auth/register", json={"email": email, "password": "Password123!", "full_name": "Alex Creator"})
    assert reg.status_code == 201, reg.text
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 2. Upload real MP4
    with sample_video_path.open("rb") as f:
        up = client.post(
            "/api/projects/upload",
            headers=headers,
            files={"file": ("sample_clipforge.mp4", f, "video/mp4")},
            data={"title": "Test Studio Video", "aspect_ratio": "9:16"},
        )
    assert up.status_code == 201, up.text
    proj = up.json()["project"]
    project_id = proj["id"]
    assert proj["status"] == "ready"
    assert proj["metadata"]["width"] == 640
    assert proj["metadata"]["height"] == 360
    assert proj["metadata"]["duration_seconds"] >= 3.5

    # 3. Create manual clip via FFmpeg cut
    clip_res = client.post(
        f"/api/clipping/projects/{project_id}/manual-clip",
        headers=headers,
        json={"title": "Opening Hook", "start_time": 0.5, "end_time": 3.0, "aspect_ratio": "9:16"},
    )
    assert clip_res.status_code == 201, clip_res.text
    clip_id = clip_res.json()["clip"]["id"]

    # 4. Save non-destructive EDL edit
    edl_res = client.put(
        f"/api/editor/projects/{project_id}",
        headers=headers,
        json={
            "clip_id": clip_id,
            "edl": {
                "aspectRatio": "9:16",
                "tracks": {"video": [{"sourceStart": 0.5, "sourceEnd": 2.8, "speed": 1.0}], "text": []},
                "properties": {"color": {"brightness": 0.05, "contrast": 1.05, "saturation": 1.0}},
            },
            "enhancements": {"audioNormalize": True},
            "reframe_config": {"aspectRatio": "9:16", "focusX": 0.5, "focusY": 0.5, "zoom": 1.0},
            "captions_override": [],
        },
    )
    assert edl_res.status_code == 200

    # 5. Import & export SRT captions
    srt_text = "1\n00:00:00,200 --> 00:00:02,000\nWelcome to CLIPFORGE Studio!\n"
    imp = client.post(f"/api/captions/projects/{project_id}/import", headers=headers, json={"content": srt_text, "language": "en"})
    assert imp.status_code == 200
    assert imp.json()["segments_imported"] == 1
    srt_dl = client.get(f"/api/captions/projects/{project_id}/export/srt", headers=headers)
    assert srt_dl.status_code == 200
    assert "Welcome to CLIPFORGE Studio!" in srt_dl.text

    # 6. Apply template
    tpl_list = client.get("/api/templates", headers=headers).json()["templates"]
    assert len(tpl_list) >= 10
    app_tpl = client.post(f"/api/templates/{tpl_list[0]['id']}/apply", headers=headers, json={"project_id": project_id, "clip_id": clip_id})
    assert app_tpl.status_code == 200

    # 7. Extract thumbnail frames
    frames_res = client.post(f"/api/thumbnails/projects/{project_id}/extract-frames?count=3", headers=headers)
    assert frames_res.status_code == 200
    assert len(frames_res.json()["frames"]) == 3

    # 8. Start real FFmpeg export & wait for completion
    exp_res = client.post(
        "/api/exports",
        headers=headers,
        json={
            "project_id": project_id,
            "clip_ids": [clip_id],
            "format": "mp4",
            "resolution": "720p",
            "fps": 24,
            "codec": "h264",
            "aspect_ratio": "9:16",
            "burnCaptions": True,
        },
    )
    assert exp_res.status_code == 202, exp_res.text
    job_id = exp_res.json()["export_job"]["id"]

    export_id = None
    for _ in range(30):
        poll = client.get(f"/api/exports/jobs/{job_id}", headers=headers).json()
        if poll["export_job"]["status"] == "completed":
            export_id = poll["exports"][0]["id"]
            break
        assert poll["export_job"]["status"] != "failed", poll["export_job"].get("error_message")
        time.sleep(0.5)

    assert export_id is not None, "Export job did not complete in time"
    direct_url = poll["exports"][0]["direct_url"]
    assert direct_url.startswith("/api/exports/s/")
    direct_res = client.get(direct_url)
    assert direct_res.status_code == 200
    assert len(direct_res.content) > 5000

    dl = client.get(f"/api/exports/{export_id}/download", headers=headers)
    assert dl.status_code == 200
    assert len(dl.content) > 5000

    # Verify regenerate & deduplicate endpoints
    regen = client.post(f"/api/clipping/clips/{clip_id}/regenerate", headers=headers)
    assert regen.status_code == 200
    dedup = client.post(f"/api/clipping/projects/{project_id}/deduplicate", headers=headers)
    assert dedup.status_code == 200

    # 9. Analytics & Billing honest checks
    an = client.get("/api/analytics", headers=headers)
    assert an.status_code == 200
    assert an.json()["summary"]["total_exports"] >= 1

    bill = client.get("/api/billing/status", headers=headers)
    assert bill.status_code == 200
    assert bill.json()["current"]["usage"]["export_count"] >= 1

    # 10. Honest error states when Gemini / Stripe keys are unset
    settings = get_settings()
    if not settings.gemini_configured:
        ai_res = client.post("/api/assistant/generate", headers=headers, json={"context_text": "Test clip"})
        assert ai_res.status_code == 503
        assert "GEMINI_API_KEY" in ai_res.json()["detail"]

    if not settings.stripe_configured:
        chk = client.post("/api/billing/checkout?plan_id=creator", headers=headers)
        assert chk.status_code == 503
        assert "STRIPE_SECRET_KEY" in chk.json()["detail"]

    # 11. Workspace creation & member invite
    ws_res = client.post("/api/workspaces", headers=headers, json={"name": "Agency Team"})
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["workspace"]["id"]
    inv = client.post(f"/api/workspaces/{ws_id}/invite", headers=headers, json={"email": "editor@clipforge.dev", "role": "editor"})
    assert inv.status_code == 201

    # 12. VTT subtitle export
    vtt_dl = client.get(f"/api/captions/projects/{project_id}/export/vtt", headers=headers)
    assert vtt_dl.status_code == 200
    assert "WEBVTT" in vtt_dl.text

    # 12b. YouTube Embed Reference Project (official oEmbed + no unauthorized video download)
    yt_imp = client.post(
        "/api/projects/import-url",
        headers=headers,
        json={"url": "https://www.youtube.com/watch?v=ed_cjMqst80", "title": "GTA Demo", "authorized_confirmed": True},
    )
    assert yt_imp.status_code == 201, yt_imp.text
    yt_proj = yt_imp.json()["project"]
    assert yt_proj["source_video"]["mime_type"] == "video/youtube-embed"
    yt_exp = client.post("/api/exports", headers=headers, json={"project_id": yt_proj["id"]})
    assert yt_exp.status_code == 400

    # 13. AI Assistant verification (live Gemini when configured, honest 503 when unset)
    assist = client.post(
        "/api/assistant/generate",
        headers=headers,
        json={"action": "full_kit", "context_text": "Creators who focus on strong 3-second hooks keep viewers engaged."},
    )
    if settings.gemini_configured:
        assert assist.status_code in (200, 503), assist.text
        if assist.status_code == 200:
            assert "titles" in assist.json()["result"]
    else:
        assert assist.status_code == 503

    # 11. Silence detection, custom caption style, thumbnail PNG save/download, team workspace
    enh = client.post(f"/api/editor/projects/{project_id}/analyze-enhancements", headers=headers)
    assert enh.status_code == 200
    assert "silences" in enh.json()

    st = client.post(
        "/api/captions/styles",
        headers=headers,
        json={"name": "Custom Brand", "config": {"fontFamily": "Inter", "fontSize": 36}},
    )
    assert st.status_code == 201

    tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    th = client.post(
        "/api/thumbnails",
        headers=headers,
        json={"project_id": project_id, "title": "Thumb1", "preset": "youtube_16_9", "format": "png", "image_data_url": tiny_png},
    )
    assert th.status_code == 201
    thumb_id = th.json()["thumbnail"]["id"]
    th_dl = client.get(f"/api/thumbnails/{thumb_id}/download", headers=headers)
    assert th_dl.status_code == 200
    assert len(th_dl.content) > 20

    ws = client.post("/api/workspaces", headers=headers, json={"name": "Agency Team"})
    assert ws.status_code == 201
    ws_id = ws.json()["workspace"]["id"]
    inv = client.post(f"/api/workspaces/{ws_id}/invite", headers=headers, json={"email": "editor@agency.dev", "role": "editor"})
    assert inv.status_code == 201

    # 12. Multi-segment EDL + text overlay + audio enhancements render
    edl2 = client.put(
        f"/api/editor/projects/{project_id}",
        headers=headers,
        json={
            "clip_id": clip_id,
            "edl": {
                "aspectRatio": "1:1",
                "tracks": {
                    "video": [
                        {"sourceStart": 0.2, "sourceEnd": 1.2, "speed": 1.0},
                        {"sourceStart": 1.5, "sourceEnd": 2.5, "speed": 1.25},
                    ],
                    "text": [{"text": "CLIPFORGE", "start": 0.0, "end": 2.0, "x": 0.5, "y": 0.2, "fontSize": 36, "color": "#FFFFFF"}],
                },
                "properties": {"color": {"brightness": 0.02, "contrast": 1.05, "saturation": 1.1}},
            },
            "enhancements": {"noiseReduction": True, "voiceEnhance": True, "audioNormalize": True},
            "reframe_config": {"aspectRatio": "1:1", "focusX": 0.5, "focusY": 0.5, "zoom": 1.0},
        },
    )
    assert edl2.status_code == 200
    exp2 = client.post(
        "/api/exports",
        headers=headers,
        json={"project_id": project_id, "clip_ids": [clip_id], "format": "mp4", "resolution": "720p", "fps": 24, "aspect_ratio": "1:1", "burnCaptions": False},
    )
    assert exp2.status_code == 202
    job2 = exp2.json()["export_job"]["id"]
    done2 = False
    for _ in range(30):
        poll2 = client.get(f"/api/exports/jobs/{job2}", headers=headers).json()
        if poll2["export_job"]["status"] == "completed":
            done2 = True
            break
        assert poll2["export_job"]["status"] != "failed", poll2["export_job"].get("error_message")
        time.sleep(0.5)
    assert done2
