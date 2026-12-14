from pathlib import Path
import os
import re

ROOTS = [
    Path(os.environ.get("HUB_DATA", "/mnt5/dataset/tamper/tamper_hub")),
    Path(os.environ.get("HUB_CHECKPOINTS", "/mnt5/dataset/tamper/checkpoints")),
]


def skills():
    result = {}
    for folder in (Path(__file__).parent / "skills", Path("/opt/hub-skills")):
        if folder.is_dir():
            for entry in sorted(folder.iterdir()):
                if (
                    re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,79}", entry.name)
                    and not entry.is_symlink()
                    and (entry / "SKILL.md").is_file()
                ):
                    result.setdefault(entry.name, entry)
    return result
