"""python -m pointiq_cloud [--port 8000]  — run the full hosted product locally.

Production: gunicorn -w 2 -b 0.0.0.0:$PORT "pointiq_cloud.app:create_app()"
"""
import argparse

from .app import create_app

ap = argparse.ArgumentParser(prog="pointiq_cloud")
ap.add_argument("--port", type=int, default=8000)
ap.add_argument("--host", default="127.0.0.1")
ap.add_argument("--db", default=None, help="SQLite file (default model/pointiq.db or $POINTIQ_DB)")
a = ap.parse_args()
create_app(a.db).run(host=a.host, port=a.port)
