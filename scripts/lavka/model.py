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


def select_weights(folds, horizon):
    """Keep entire target dates together. Never tune on the gate window."""
    baseline = np.array([0., 0., 0., 0., 1.])
    exact = [(target, err) for target, h, err in folds if h == horizon]
    if len(exact) < 10:
        return baseline
    gate = sorted(exact, key=lambda x: x[0])[-5:]
    # All training outcomes must be known by the first validation origin.
    pool = [(h, err) for target, h, err in folds if target <= gate[0][0]-horizon]
    if len(pool) < 20:
        return baseline
    errors = np.stack([e for _, e in sorted(pool, key=lambda x: abs(x[0]-horizon))[:30]])
    scores = 1/(1+np.mean(abs(errors), axis=0))
    weights = scores/scores.sum()
    validation = np.stack([e for _, e in gate])
    return weights if np.abs(validation @ weights).sum() < np.abs(validation[:, -1]).sum() else baseline


def train(series, issued):
    obs = {date.fromisoformat(r["d"]): r["n"] for r in series}
    first, last = min(obs), max(obs)
    gap = (issued - last).days
    if not 0 <= gap <= 7 or len(obs) < 35:
        raise ValueError("Insufficient or stale sample")
    first = max(first, last - 364*DAY)
    values = np.array([obs.get(first+i*DAY, np.nan) for i in range((last-first).days+1)], dtype=float)
    steps = 30+gap
    confirmed = {date.fromisoformat(r["d"]) for r in series if r.get("verified")}
    folds = []
    for end in range(max(28, len(values)-90), len(values)) if confirmed else []:
        if not np.isfinite(values[end-1]) or np.isfinite(values[:end]).sum() < 24:
            continue
        size = min(steps, len(values)-end)
        y = values[end:end+size]
        preds = predict(values[:end], first, size)
        folds.extend((end+h, h+1, preds[h]-a) for h, a in enumerate(y)
                     if np.isfinite(a) and first+(end+h)*DAY in confirmed)
    result = []
    for i, pred in enumerate(predict(values, first, steps)[gap:]):
        horizon = i+1+gap
        weights = select_weights(folds, horizon)
        errors = [-float(e@weights) for _, h, e in folds if h == horizon]
        result.append(dict(h=i+1, center=float(pred@weights), weights=weights.tolist(),
                           errors=errors, components=pred.tolist()))
    return result


def calculate(payload):
    rows = payload["rows"]
    output = []
    for city in sorted({r["city"] for r in rows}):
        series = [r for r in rows if r["city"] == city]
        for forecast in train(series, date.fromisoformat(payload["issued"])):
            output.append(dict(city=city, **forecast))
    return dict(base=payload["base"], forecasts=output)
