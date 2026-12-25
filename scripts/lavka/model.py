"""Only day, city and aggregate demand are used. No data printed or persisted."""
import json
import warnings
from datetime import date, timedelta
from pathlib import Path
import numpy as np
from catboost import CatBoostRegressor
from statsmodels.tsa.statespace.sarimax import SARIMAX
from statsmodels.tsa.holtwinters import ExponentialSmoothing

CAL = json.loads((Path(__file__).resolve().parents[2] / "src/lib/portal/calendar.json").read_text(encoding="utf-8"))
DAY = timedelta(days=1)


def flags(d):
    label = CAL.get(d.isoformat(), "")
    off = bool(label and not label.startswith("Рабоч"))
    return [int(off), int(not label and d.weekday() > 4 or off)]


def predict(values, start, steps):
    idx = np.arange(len(values))
    valid = np.isfinite(values)
    y = np.interp(idx, idx[valid], values[valid])
    days = [start + i * DAY for i in range(len(y) + steps)]
    exog = np.array([flags(d) for d in days], dtype=float)
    history = len(y)
    # The state space filter skips missing observations. Interpolation is
    # confined to the training prefix for ETS and autoregressive features.
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        ets = ExponentialSmoothing(y, trend="add", damped_trend=True,
                                   seasonal="add", seasonal_periods=7).fit()
        ar = SARIMAX(values, exog=exog[:history], order=(1, 0, 0),
                     seasonal_order=(1, 0, 0, 7), trend="c").fit(disp=False, maxiter=80)
    def features(i, v):
        return [days[i].weekday(), *exog[i], v[i-1], v[i-7], np.mean(v[i-7:i]),
                np.mean(v[i-14:i]), v[i-1] - v[i-7]]
    eligible = [i for i in range(14, history) if valid[i]]
    tree = CatBoostRegressor(depth=3, iterations=75, learning_rate=.055,
                             thread_count=1, random_seed=42, verbose=False,
                             allow_writing_files=False, allow_const_label=True)
    tree.fit([features(i, y) for i in eligible], y[eligible])
    v = list(y)
    for i in range(history, history+steps):
        v.append(max(0., float(tree.predict([features(i, v)])[0])))
    forecasts = np.array([v[history:], ar.forecast(steps, exog=exog[history:]),
                          ets.forecast(steps), np.resize(y[-7:], steps), np.repeat(y[-1], steps)]).T
    if not np.isfinite(forecasts).all():
        raise ValueError("Non-finite model output")
    return forecasts.clip(0)


def train(series, issued):
    obs = {date.fromisoformat(r["d"]): r["n"] for r in series}
    first, last = min(obs), max(obs)
    gap = (issued - last).days
    if not 0 <= gap <= 7 or len(obs) < 35:
        raise ValueError("Insufficient or stale sample")
    first = max(first, last - 364*DAY)
    values = np.array([obs.get(first+i*DAY, np.nan) for i in range((last-first).days+1)], dtype=float)
    steps = 30+gap
    folds = []
    for end in range(max(28, len(values)-56), len(values), 2):
        if not np.isfinite(values[end-1]) or np.isfinite(values[:end]).sum() < 24:
            continue
        size = min(steps, len(values)-end)
        y = values[end:end+size]
        preds = predict(values[:end], first, size)
        folds.extend((h+1, preds[h]-a) for h, a in enumerate(y) if np.isfinite(a))
    if len(folds) < 20:
        raise ValueError("Not enough walk-forward errors")
    result = []
    for i, pred in enumerate(predict(values, first, steps)[gap:]):
        residual = np.stack([e for h,e in sorted(folds,key=lambda f:abs(f[0]-i-1-gap))[:30]])
        scores = 1/(1+np.mean(abs(residual), axis=0))
        weights = scores/scores.sum()
        result.append(dict(h=i+1, center=float(pred@weights), weights=weights.tolist(),
                           errors=(-residual@weights).tolist(), components=pred.tolist()))
    return result


def calculate(payload):
    rows = payload["rows"]
    output = []
    for city in sorted({r["city"] for r in rows}):
        series = [r for r in rows if r["city"] == city]
        for forecast in train(series, date.fromisoformat(payload["issued"])):
            output.append(dict(city=city, **forecast))
    return dict(base=payload["base"], forecasts=output)
