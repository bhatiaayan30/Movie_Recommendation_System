from datetime import date


def validate_iso_date_range(request, lower_name, upper_name, label):
    values = {}
    for name in (lower_name, upper_name):
        value = request.GET.get(name, "")
        if not value:
            continue
        try:
            if date.fromisoformat(value).isoformat() != value:
                raise ValueError
        except (TypeError, ValueError):
            return {}, f"{name} must use YYYY-MM-DD."
        values[name] = value
    lower, upper = values.get(lower_name), values.get(upper_name)
    if lower and upper and lower > upper:
        return {}, f"The {label} start must not be after the end."
    return values, None


def validate_numeric_filters(request, definitions):
    values = {}
    for name, (minimum, maximum, parse) in definitions.items():
        raw = request.GET.get(name, "")
        if not raw:
            continue
        try:
            number = parse(raw)
        except (TypeError, ValueError, OverflowError):
            return {}, f"{name} must be a valid number."
        if not minimum <= number <= maximum:
            return {}, f"{name} must be between {minimum} and {maximum}."
        values[name] = number
    return values, None


def ordered_range_error(values, lower_name, upper_name, message):
    if lower_name in values and upper_name in values and values[lower_name] > values[upper_name]:
        return message
    return None
