"""Optional Playwright checks for the two-draft view. All fixtures are local."""

from copy import deepcopy
import json
import os
import subprocess

from playwright.sync_api import expect, sync_playwright

from browser_test import ROOT, SOURCE, URL, example, file


def draft(name):
    return json.loads((ROOT / "examples/drafts" / (name + ".json")).read_bytes())


def run(browser, engine, locale):
    zh = locale == "zh-CN"
    context = browser.new_context(
        viewport={"width": 1300, "height": 930},
        locale=locale, offline=engine == "chromium", accept_downloads=True,
    )
    errors = []
    saved = None

    def respond(route):
        url = route.request.url.split("#")[0]
        if url == URL or url == URL + "saved" and saved:
            route.fulfill(
                body=SOURCE if url == URL else saved,
                content_type="text/html;charset=utf-8",
            )
        else:
            errors.append(url[:140])
            route.abort()

    context.route("**/*", respond)
    page = context.new_page()
    page.set_default_timeout(9000)
    page.on("pageerror", lambda e: errors.append(str(e)[:180]))
    page.on("console", lambda m: errors.append(m.text[:180]) if m.type == "error" else None)
    get = page.locator

    def click(selector):
        get(selector).first.click()

    def download(button, filename):
        with page.expect_download() as event:
            click(button)
        artifact = event.value
        assert artifact.suggested_filename == filename
        return artifact.path().read_bytes()

    def counts():
        data = download("#dCounts", "draft-counts.json")
        for token in [b"lin24", b"PRIVATE", b"tide.", b"script", b"wave", b"wind"]:
            assert token not in data
        return json.loads(data)

    def check(low, high):
        report = counts()
        assert [report["minimum"], report["maximum"]] == [low, high], report
        return report

    def details():
        click("#dPrivate")
        expect(get("#dExport")).to_be_visible()
        data = download("#dSave", "draft-pairings.json")
        for token in [b"PRIVATE-SENTENCE", b"PRIVATE-AFFIX", b"PRIVATE-TITLE", b"<img"]:
            assert token not in data
        return json.loads(data)

    def upload(a, b, library=None, current=None):
        click("#open")
        for name, contents in [
            ("dA", a), ("dB", b), ("dOld", library if library is not None else example("original")),
            ("dNew", current),
        ]:
            if contents is not None:
                get("#" + name).set_input_files(file("PRIVATE-" + name, contents))

    def compare(*args):
        upload(*args)
        click("#dRun")
        expect(get("#dFiles")).to_be_hidden()

    page.goto(URL + ("#drafts-zh" if zh else "#drafts"))
    expect(get("#draftView")).to_be_visible()
    expect(get("#keyView")).to_be_hidden()
    expect(get(".dRow")).to_have_count(4)
    expect(get("#dRows .alert")).to_have_count(2)
    expect(get(".dProof")).to_contain_text("[1, p. 8]")
    assert check(2, 2)["sameUses"]
    raw = subprocess.check_output([
        "node", "drafts.cjs", "examples/drafts/before.json", "examples/drafts/after.json",
        "examples/keys/original.json", "--details",
    ], cwd=ROOT)
    assert json.loads(raw) == details()
    click(".dRow:nth-child(2)")
    expect(get("#dPair")).to_have_text("A2 → B2")
    expect(get(".dProof")).to_contain_text("[2, p. 8]")
    click("#guide")
    expect(get("#dHelp")).to_be_visible()
    page.keyboard.press("Escape")
    click("#dCopies")
    assert check(1, 3)["uncertainGroups"] == 1
    click("#dMax")
    expect(get("#dRows .alert")).to_have_count(3)
    get("#dPickB").fill("5")
    click(".dConfirm button")
    expect(get(".dTrouble")).not_to_be_empty()
    get("#dPickB").fill("1")
    click(".dConfirm button")
    assert check(1, 1)["pinned"] == 1
    click("#lang")
    click("#dSwitch")
    expect(get("#map")).to_be_visible()
    click("#dSwitch")
    assert details()["pins"] == [[1, 1]]
    click(".dConfirm button")
    assert check(1, 3)["pinned"] == 0
    click("#dMin")
    click(".dConfirm button")
    click("#dReset")
    check(1, 3)
    click("#dRekey")
    assert not check(0, 0)["review"]
    get("#dFilter").select_option("renamed")
    expect(get(".dRow")).to_have_count(3)
    get("#dSearch").fill("A1")
    expect(get("#dPair")).to_have_text("A1 → B4")
    get("#dSearch").fill("nothing like this")
    expect(get("#dEmpty")).to_be_visible()
    click("#dClear")
    expect(get(".dRow")).to_have_count(4)
    click("#lang")

    a = draft("before")
    library = example("original")
    first = a["blocks"][1]
    first["c"][0]["c"] = "PRIVATE-SENTENCE"
    record = first["c"][-2]["c"][0][0]
    record["citationId"] = library[0]["id"] = "PRIVATE-ID"
    library[0]["title"] = "<img src=x>PRIVATE-TITLE"
    library[0]["DOI"] = "10.0000/private-paper"
    record["citationPrefix"] = [{"t": "Str", "c": "PRIVATE-AFFIX"}]
    group = first["c"][-2]["c"][0]
    group.insert(0, deepcopy(a["blocks"][2]["c"][-2]["c"][0][0]))
    b = deepcopy(a)
    b["blocks"][1]["c"][-2]["c"][0][1]["citationSuffix"][2]["c"] = "p. 241"
    compare(a, b, library)
    expect(get(".dQuote")).to_have_count(0)
    expect(get(".dPaper img")).to_have_count(0)
    expect(get("#dFocus")).not_to_contain_text("PRIVATE-AFFIX")
    expect(get(".dSlot .tiny")).to_have_text("2 / 2")
    assert check(1, 1)["sameUses"]
    click("#dWords")
    expect(get(".dRow").first).to_contain_text("PRIVATE-SENTENCE")
    expect(get("#dFocus")).to_contain_text("PRIVATE-AFFIX")
    expect(get("#dFocus")).to_contain_text("241")
    click(".dSlot button:first-child")
    expect(get(".dSlot .tiny")).to_have_text("1 / 2")
    click(".dSlot button:last-child")
    click("#lang")
    expect(get(".dRow").first).to_contain_text("PRIVATE-SENTENCE")
    assert details()["original"]["references"][1]["key"] == "PRIVATE-ID"
    saved = download("#offline", "papertrail-bridge.html")
    assert b"PRIVATE" not in saved and b"private-paper" not in saved
    click("#dWords")

    upload(b'{"meta":{},"meta":{}}', b, library)
    click("#dRun")
    expect(get("#dError")).not_to_be_empty()
    expect(get("#dError")).not_to_contain_text("PRIVATE")
    click("#dFiles .close")
    check(1, 1)
    upload(a, b, library)
    page.evaluate("""() => {
        const f = document.getElementById("dA").files[0];
        const read = f.arrayBuffer.bind(f);
        f.arrayBuffer = () => new Promise(done => {window.finishRead = () => read().then(done);});
    }""")
    click("#dRun")
    expect(get("#dRun")).to_be_disabled()
    click("#dFiles .close")
    click("#dCopies")
    page.evaluate("window.finishRead()")
    check(1, 3)
    compare(draft("before"), draft("rekeyed"), example("original"), example("updated"))
    assert not check(0, 0)["review"]
    compare(draft("copies"), draft("revised"), example("original")[1:])
    missing = check(0, 0)
    assert missing["review"] and missing["sameUses"] is None and missing["unresolvedBefore"] == 3
    expect(get("#dPager")).to_be_visible()
    click("#dNext")
    expect(get(".dRow")).to_have_count(1)
    click("#dPrev")
    expect(get(".dRow")).to_have_count(5)
    empty = {**a, "meta": {}, "blocks": []}
    compare(empty, empty)
    expect(get("#dEmpty")).to_be_visible()
    assert check(0, 0)["review"]

    page.goto(URL + "saved#copies-zh")
    expect(get("html")).to_have_attribute("lang", "zh-CN")
    check(1, 3)
    page.set_viewport_size({"width": 320, "height": 720})
    click("#dMax")
    click(".dRow:nth-child(2)")
    expect(get("#dReason")).to_be_focused()
    click("#dBack")
    expect(get(".dRow:nth-child(2)")).to_be_focused()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    click("#dSwitch")
    expect(get("#map")).to_be_visible()
    assert not errors, errors
    context.close()
    print(engine, locale, "OK · drafts, pins, stale reads, local privacy, offline copy", flush=True)


if __name__ == "__main__":
    name = os.getenv("ENGINE", "chromium")
    with sync_playwright() as pw:
        browser = getattr(pw, name).launch(executable_path=os.getenv(name.upper() + "_PATH") or None)
        for locale in ("en-US", "zh-CN"):
            run(browser, name, locale)
        browser.close()
