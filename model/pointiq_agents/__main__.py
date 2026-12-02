"""python -m pointiq_agents <command>

  run <inbox|delivery|marketing|sales|handoff|all>   run agents now (what the cron jobs call)
  import <accounts.csv>                              load target accounts into the CRM
  digest                                             print the sensor digest
  playbook                                           print the go-to-market playbook as Markdown

Uses the same database as PointIQ Cloud ($POINTIQ_DB, default model/pointiq.db).
"""
import argparse
import json
import os
from pathlib import Path

from pointiq_cloud import db as cloud_db

from . import hq
from .routes import import_accounts
from .docs import playbook_markdown

ap = argparse.ArgumentParser(prog="pointiq_agents")
sub = ap.add_subparsers(dest="cmd", required=True)
r = sub.add_parser("run"); r.add_argument("agent", choices=list(hq.AGENTS) + ["all"])
i = sub.add_parser("import"); i.add_argument("csv")
sub.add_parser("digest")
sub.add_parser("playbook")
ap.add_argument("--db", default=os.environ.get("POINTIQ_DB", str(Path(__file__).resolve().parents[1] / "pointiq.db")))
a = ap.parse_args()

if a.cmd == "playbook":
    print(playbook_markdown())
    raise SystemExit
con = cloud_db.connect(a.db)
cloud_db.init(con)
hq.seed(con)
if a.cmd == "run":
    print(json.dumps(hq.run(con, a.agent), indent=2, default=str))
elif a.cmd == "import":
    print(f"Imported {import_accounts(con, Path(a.csv).read_text())} accounts")
elif a.cmd == "digest":
    print(hq.digest(con, {}))
