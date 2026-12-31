"""Build recipe_web.zip: the Lambda code plus the page from dashboard/.

Usage: python recipe_web/build.py
"""
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PAGE = HERE.parent / "dashboard"
OUT = HERE / "recipe_web.zip"

with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(HERE / "lambda_function.py", "lambda_function.py")
    for file in sorted(PAGE.rglob("*")):
        name = file.relative_to(PAGE)
        # data/ is only for running the page locally, and the demo pages are for developers
        if file.is_file() and name.parts[0] != "data" and not file.name.endswith("-demo.html"):
            z.write(file, f"web/{name.as_posix()}")
    count = len(z.namelist())
print(f"{OUT}: {count} files, {OUT.stat().st_size / 1e6:.1f} MB")
