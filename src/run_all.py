"""Run the whole pipeline end to end: python src/run_all.py"""
import runpy
import time
from pathlib import Path

HERE = Path(__file__).parent
STEPS = ["01_population.py", "02_events.py", "03_geometry.py", "04_rates_groups.py", "05_build_app_data.py"]

if __name__ == "__main__":
    import sys

    sys.path.insert(0, str(HERE))
    t0 = time.time()
    for step in STEPS:
        t = time.time()
        runpy.run_path(str(HERE / step), run_name="__main__")
        print(f"   ({time.time() - t:.1f} s)")
    print(f"Pipeline finished in {time.time() - t0:.0f} s. Open app/index.html in a browser.")
