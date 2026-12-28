"""Build one portable skills-only archive from the reviewed source tree."""
from pathlib import Path
import sys
from zipfile import ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugins/project-k"
FILES = ("plugin.json", "skills/setup/SKILL.md", "skills/project-k/SKILL.md",
         "skills/project-k/native.md", "skills/project-k/workflow.md", "LICENSE", "NOTICE.md")


def build(output):
    if ROOT in output.resolve().parents or output.resolve() == ROOT:
        raise ValueError("Choose a new file outside the source tree")
    entries = {}
    for name in FILES:
        path = (ROOT if name in ("LICENSE", "NOTICE.md") else PLUGIN) / name
        if path.resolve() != path or not path.is_file():
            raise ValueError("Expected a regular file")
        entries[name] = path.read_bytes()
    with ZipFile(output, "x", compression=ZIP_STORED) as archive:
        for name, content in entries.items():
            entry = ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, content)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
