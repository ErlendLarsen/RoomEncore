from roomencore.pairing import PairingCodes


def make(now=None):
    now = now if now is not None else [1000.0]
    return PairingCodes(clock=lambda: now[0]), now


def test_create_gives_six_digits_and_expiry():
    codes, now = make()
    code, expires_at = codes.create()
    assert len(code) == 6 and code.isdigit()
    assert expires_at == now[0] + 300


def test_claim_is_single_use():
    codes, _ = make()
    code, _ = codes.create()
    assert codes.claim(code)
    assert not codes.claim(code)


def test_wrong_code_fails():
    codes, _ = make()
    code, _ = codes.create()
    assert not codes.claim("000000" if code != "000000" else "111111")
    assert codes.claim(code)


def test_code_expires_after_five_minutes():
    codes, now = make()
    code, _ = codes.create()
    now[0] += 300
    assert not codes.claim(code)


def test_at_most_five_live_codes_oldest_dropped():
    codes, _ = make()
    made = [codes.create()[0] for _ in range(6)]
    assert not codes.claim(made[0])
    assert all(codes.claim(c) for c in made[1:])


def test_twenty_failures_cancel_all_live_codes():
    codes, _ = make()
    code, _ = codes.create()
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(19):
        assert not codes.claim(wrong)
    assert codes.claim(code)
    code, _ = codes.create()
    for _ in range(20):
        codes.claim(wrong)
    assert not codes.claim(code)


def test_failure_counter_resets_after_cancel():
    codes, _ = make()
    for _ in range(20):
        codes.claim("x")
    code, _ = codes.create()
    for _ in range(19):
        codes.claim("x")
    assert codes.claim(code)


def test_new_codes_are_unique_among_live():
    codes, _ = make()
    made = [codes.create()[0] for _ in range(5)]
    assert len(set(made)) == 5
