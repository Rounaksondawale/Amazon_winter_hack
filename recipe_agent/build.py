"""Build recipe_agent.zip for AWS Lambda (Python 3.12, x86_64).

Usage: pip install uv
       python recipe_agent/build.py
"""
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
BUILD = HERE / "build"

shutil.rmtree(BUILD, ignore_errors=True)
subprocess.run([
    sys.executable, "-m", "uv", "pip", "install", "-q", "-r", str(HERE / "requirements.txt"),
    "--target", str(BUILD), "--only-binary", ":all:",
    "--python-version", "3.12", "--python-platform", "x86_64-manylinux_2_28",
], check=True)
shutil.copy(HERE / "lambda_function.py", BUILD / "lambda_function.py")
shutil.copy(HERE.parent / "visual_analysis" / "lambda_function.py", BUILD / "visual_analysis.py")
shutil.copy(HERE / "calibration.json", BUILD / "calibration.json")

zip_path = shutil.make_archive(str(HERE / "recipe_agent"), "zip", BUILD)
unzipped = sum(f.stat().st_size for f in BUILD.rglob("*") if f.is_file())
print(f"{zip_path}: {Path(zip_path).stat().st_size / 1e6:.0f} MB zipped, {unzipped / 1e6:.0f} MB unzipped")
