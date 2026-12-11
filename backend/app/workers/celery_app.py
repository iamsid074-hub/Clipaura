from celery import Celery
from app.core.config import get_settings

settings = get_settings()

celery_app = Celery(
    "clipforge",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
)


@celery_app.task(name="clipforge.run_analysis_job")
def celery_run_analysis_job(job_id: str) -> None:
    from app.services.job_service import execute_analysis_job
    execute_analysis_job(job_id)


@celery_app.task(name="clipforge.run_export_job")
def celery_run_export_job(export_job_id: str) -> None:
    from app.services.job_service import execute_export_job
    execute_export_job(export_job_id)
