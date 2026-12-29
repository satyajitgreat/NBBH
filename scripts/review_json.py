"""Read local review JSON without silently choosing between conflicting fields."""
import json
import math


def parse_review(text):
    def members(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("Duplicate review field")
            result[key] = value
        return result

    def finite(token):
        value = float(token)
        if not math.isfinite(value):
            raise ValueError("Non-finite review number")
        return value

    return json.loads(text, object_pairs_hook=members, parse_constant=finite, parse_float=finite)
