import os
import json
from urllib.request import Request, urlopen
import subprocess
import sys


def call(body):
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=lavka-forecast"
    request = Request(url, headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with urlopen(request, timeout=30) as response:
        token = json.load(response)["value"]
    request = Request("https://lrlrheimoexvtqlxeysm.supabase.co/functions/v1/lavka-ml",
                      data=json.dumps(body, allow_nan=False).encode(),
                      headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    with urlopen(request, timeout=60) as response:
        return json.load(response)


if __name__ == "__main__":
    data = call({})
    if data:
        subprocess.run([sys.executable, "-m", "pip", "install", "--only-binary=:all:",
                        "-r", "scripts/lavka/requirements.txt"], check=True)
        from model import calculate
        if not call(calculate(data)):
            raise RuntimeError("Run superseded")
        print("Forecast stored")
    else:
        print("No eligible batch")
