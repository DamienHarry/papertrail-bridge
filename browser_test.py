"""Optional cross-engine UI tests. Only fictional local bibliographies are read."""

import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
SOURCE = (ROOT / "index.html").read_bytes()
URL = "https://papertrail.test/"


def example(name):
    return json.loads((ROOT / "examples/keys" / (name + ".json")).read_bytes())


def file(name, payload):
    data = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
    return {"name": name + ".json", "mimeType": "application/json", "buffer": data}


def run(browser, engine, lang):
    context = browser.new_context(
        viewport={"width": 1280, "height": 920},
        locale=lang,
        offline=engine == "chromium",
        accept_downloads=True,
    )
    errors = []
    saved_copy = None

    def route(request):
        url = request.request.url.split("#", 1)[0]
        if url in (URL, URL + "copy"):
            content = SOURCE if url == URL else saved_copy
            request.fulfill(body=content, content_type="text/html;charset=utf-8")
        else:
            errors.append(url[:100])
            request.abort()

    context.route("**/*", route)
    page = context.new_page()
    page.set_default_timeout(7000)
    page.on("pageerror", lambda error: errors.append(str(error)[:130]))
    page.on(
        "console",
        lambda msg: errors.append(msg.text[:160]) if msg.type == "error" else None,
    )
    get = page.locator

    def click(selector):
        get(selector).first.click()

    def download(selector, filename):
        with page.expect_download() as event:
            click(selector)
        result = event.value
        assert result.suggested_filename == filename
        return result.path().read_bytes()

    def totals():
        raw = download("#stats", "papertrail-counts.json")
        for token in (b"PRIVATE", b"tide.", b"lin24", b"http", b"script", b"paper.md"):
            assert token not in raw
        return json.loads(raw)

    def export():
        click("#save")
        expect(get("#export")).to_be_visible()
        data = download("#download", "relinked.json")
        expect(get("#export")).to_be_hidden()
        return json.loads(data)

    def choose(a, b, manuscript=None):
        click("#open")
        for name, data in [("old", a), ("updated", b), ("doc", manuscript)]:
            if data is not None:
                get("#" + name).set_input_files(file("PRIVATE-" + name, data))

    def finish():
        click("#run")
        expect(get("#files")).to_be_hidden()

    page.goto(URL)
    expect(get("#title")).to_contain_text("5")
    expect(get("#links svg path")).to_have_count(4)
    expect(get("#links .selected")).to_have_count(3)
    expect(get(".book.match .key")).to_have_text("lin24c")
    expect(get(".book.changed .key")).to_have_text("lin24a")
    expect(get(".excerpt")).to_contain_text("Wind sensors")
    click(".words button:last-child")
    expect(get(".excerpt")).to_contain_text("Compare the instruments")
    click(".entry:has-text('reed21')")
    expect(get(".excerpt")).to_contain_text("clock was checked")
    click(".entry:has-text('lin24a')")
    click("#more summary")
    expect(get("#cycles code")).to_contain_text("lin24a → lin24c → lin24b → lin24a")
    click("#preview")
    expect(get(".book.changed")).to_have_count(0)
    expect(get(".book.match .key")).to_have_text("lin24a")
    expect(get(".book.match .title")).to_contain_text("Wind sensors")
    assert totals() == example("counts")
    click("#raw")
    get("#search").fill("tide.wind")
    expect(get(".entry")).to_have_count(2)
    assert export() == example("original")
    get("#search").fill("no-reference-here")
    expect(get("#clear")).to_be_visible()
    click("#clear")
    click("button[data-filter='reused']")
    expect(get(".entry")).to_have_count(3)
    click("button[data-filter='missing']")
    expect(get("#clear")).to_be_visible()
    click("#clear")
    click("#guide")
    click("#tryConflict")
    expect(get("#save")).to_be_disabled()
    expect(get("#preview")).to_be_disabled()
    get("#filter").select_option("issue")
    expect(get(".entry")).to_have_count(2)
    assert totals()["review"] == 2
    click("#sample")
    expect(get("#save")).to_be_enabled()
    click("#open")
    click("#run")
    expect(get("#fileError")).not_to_be_empty()
    get("#old").set_input_files(file("broken", b'[{"id":"x","id":"y"}]'))
    get("#updated").set_input_files(file("fresh", example("updated")))
    click("#run")
    expect(get("#fileError")).to_contain_text("JSON")
    page.keyboard.press("Escape")
    expect(get("#files")).to_be_hidden()
    assert totals() == example("counts")
    a = example("original")
    b = example("updated")
    d = example("manuscript")
    ident = "OTHER-PRIVATE-ID"
    a[0]["id"] = b[0]["id"] = ident
    a[0]["title"] = b[2]["title"] = "<img src='/private'> PRIVATE TITLE </script>"
    b[2]["note"] = "PRIVATE NOTE"
    b[2]["file"] = "PRIVATE FILE"
    b[2]["page"] = "177–182"
    d = json.loads(
        json.dumps(d).replace("lin24a", ident).replace("Wind", "PRIVATE-SENTENCE")
    )
    d["meta"]["bibliography"] = {"t": "MetaString", "c": "PRIVATE-BIB.json"}
    choose(a, b, d)
    finish()
    private = totals()
    assert private["misdirected"] == 5 and private["omittedFields"] == 2
    assert private["metadataEdits"] == 1 and private["bibliography"]
    expect(get("#focus")).to_have_text(ident)
    expect(get(".words .excerpt")).to_have_count(0)
    expect(get("#detail img")).to_have_count(0)
    click(".words button")
    expect(get(".excerpt")).to_contain_text("PRIVATE-SENTENCE")
    saved_copy = download("#offline", "papertrail-bridge.html")
    assert b"PRIVATE" not in saved_copy and b"OTHER-PRIVATE" not in saved_copy
    output = export()
    assert output[0]["page"] == "177–182" and output[0]["id"] == ident
    assert "note" not in output[0] and "file" not in output[0]
    assert "PRIVATE-SENTENCE" not in str(output)
    choose(a, output, d)
    finish()
    assert totals()["status"] == "clear"
    get("#filter").select_option("edits")
    expect(get(".entry")).to_have_count(1)
    entries = [
        {
            "type": "article-journal",
            "id": f"k{i}",
            "DOI": f"10.0000/experiment.{i}",
            "title": f"Measurement {i}",
        }
        for i in range(83)
    ]
    choose(entries, list(reversed(entries)), d)
    click("#unpick")
    finish()
    assert totals()["citations"] is None
    expect(get("#page")).to_have_text("1–6 / 83")
    click("#next")
    expect(get("#page")).to_have_text("7–12 / 83")
    click("#previous")
    get("#search").fill("k82")
    expect(get("#focus")).to_have_text("k82")
    click("#lang")
    expect(get("#focus")).to_have_text("k82")
    click("#lang")
    assert export() == entries
    # Simulate a large read that finishes after closing the dialog.
    choose(a, b, d)
    page.evaluate("""() => {
      const file = document.getElementById("old").files[0];
      const old = file.arrayBuffer.bind(file);
      file.arrayBuffer = () => new Promise(resolve => {window.finishRead = () => old().then(resolve);});
    }""")
    click("#run")
    expect(get("#run")).to_be_disabled()
    click("#files .close")
    click("#problem")
    page.evaluate("window.finishRead()")
    assert totals()["review"] == 2
    page.goto(URL + "copy#zh")
    expect(get("#focus")).to_have_text("lin24a")
    expect(get("html")).to_have_attribute("lang", "zh-CN")
    assert totals() == example("counts")
    page.set_viewport_size({"width": 320, "height": 740})
    click(".entry:has-text('lin24b')")
    expect(get("#proof")).to_be_focused()
    click("#back")
    expect(get(".entry:has-text('lin24b')")).to_be_focused()
    page.goto(URL + "#conflict-zh")
    expect(get("#save")).to_be_disabled()
    expect(get("html")).to_have_attribute("lang", "zh-CN")
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0
    assert not errors, errors
    context.close()
    print(
        engine,
        lang,
        "OK · paths, contexts, library, exports and stale reads",
        flush=True,
    )


if __name__ == "__main__":
    name = os.getenv("ENGINE", "chromium")
    with sync_playwright() as pw:
        browser = getattr(pw, name).launch(
            executable_path=os.getenv(name.upper() + "_PATH") or None
        )
        for locale in ("en-US", "zh-CN"):
            run(browser, name, locale)
        browser.close()
