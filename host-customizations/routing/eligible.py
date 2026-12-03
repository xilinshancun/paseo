"""Offline routing rule for already-verified candidates in preference order."""

import json
import math
import sys


def eligible(candidate, long_task):
    """The caller supplies every applicable time and model limit for this account."""
    windows = candidate.get("remaining_percent", [])
    if not (candidate.get("verified") is True and candidate.get("model_available") is True
            and candidate.get("permissions_match") is True and isinstance(windows, list) and windows):
        return False
    for value in windows:
        if type(value) not in (int, float) or not math.isfinite(value) or not 0 < value <= 100:
            return False
        if long_task and value < 10:
            return False
    return True


if __name__ == "__main__":
    data = json.load(sys.stdin)
    selected = next((item["provider"] for item in data["candidates"]
                     if eligible(item, data["long_task"])), None)
    print(json.dumps({"provider": selected}))
    sys.exit(0 if selected is not None else 1)
