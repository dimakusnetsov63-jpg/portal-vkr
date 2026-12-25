import unittest
from datetime import date
import numpy as np
from model import flags, predict, train, select_weights


class ModelTest(unittest.TestCase):
    def test_gate(self):
        samples = [(i, 7, np.array([0.,0.,0.,0.,10.])) for i in range(40)]
        self.assertLess(select_weights(samples,7)[4],1)
        self.assertEqual(select_weights(samples,14)[4],1)
        bad = [(i,7,np.array([20.,20.,20.,20.,1.])) for i in range(40,45)]
        self.assertEqual(select_weights(samples+bad,7)[4],1)
    def test_calendar(self):
        self.assertEqual(flags(date(2027, 2, 20)), [0, 0])
        self.assertEqual(flags(date(2027, 2, 22)), [1, 1])

    def test_missing_and_horizon(self):
        data = np.arange(45, dtype=float) % 7 + 4
        data[8] = np.nan
        matrix = predict(data, date(2026, 11, 12), 30)
        self.assertEqual(matrix.shape, (30, 5))
        self.assertTrue(np.all(matrix >= 0))
        self.assertTrue(np.isnan(data[8]))

    def test_reject_stale(self):
        with self.assertRaises(ValueError):
            train([dict(d="2026-10-10", n=4)], date(2026, 12, 31))


if __name__ == "__main__":
    unittest.main()
