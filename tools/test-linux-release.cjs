"use strict";

// Boot the exact Pages artifact before publishing it. Only its HTTPS responses
// are substituted; the file page, browser storage, workers and Debian are real.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const puppeteer = require("puppeteer-core");

async function main() {
    const site = path.resolve(process.argv[2]);
    const browser = await puppeteer.launch({ executablePath: process.argv[3], pipe: true,
        args: ["--no-sandbox"] });
    try {
        for (const fromDisk of [true, false]) {
            const context = await browser.createBrowserContext();
            const page = await context.newPage();
            const requested = new Set();
            let offline = false;
            page.setDefaultTimeout(90000);
            await page.setRequestInterception(true);
            page.on("request", async request => {
                const url = new URL(request.url());
                if (url.protocol !== "https:" && url.protocol !== "http:") return request.continue();
                if (url.origin !== "https://susi.ai" || offline) return request.abort();
                const filename = path.join(site, url.pathname);
                try {
                    const body = await fs.readFile(filename);
                    const type = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json",
                        ".css": "text/css" }[path.extname(filename)] || "application/octet-stream";
                    requested.add(url.pathname);
                    await request.respond({ status: 200, headers: { "Access-Control-Allow-Origin": "*" }, contentType: type, body });
                } catch {
                    await request.respond({ status: 404 });
                }
            });
            try {
                const url = fromDisk ? pathToFileURL(path.resolve("docs/linux.html")).href : "https://susi.ai/linux.html";
                await page.goto(url, { waitUntil: "domcontentloaded" });
                await page.waitForSelector("#console-chat-toggle:enabled");
                await page.focus(".xterm-helper-textarea");
                await page.keyboard.type("printf booted > release-test.txt; exit");
                await page.keyboard.press("Enter");
                await page.waitForFunction(() => document.querySelector("#console-status").textContent.includes("Bash exited"));
                const contents = await page.evaluate(async () =>
                    new TextDecoder().decode(await vfs.fileSystem.readBytes("/release-test.txt")));
                assert.equal(contents, "booted");
                for (const name of ["release.json", "terminal-sdk.js", "debian.erofs", "unkernel.wasm"]) {
                    assert.ok([...requested].some(url => url.endsWith("/" + name)), "Missing HTTPS request for " + name);
                }
                if (fromDisk) {
                    offline = true;
                    await page.reload({ waitUntil: "domcontentloaded" });
                    await page.waitForSelector("#console-chat-toggle:enabled");
                }
                console.log(fromDisk ? "File launch, guest write and cached offline restart passed" : "Hosted launch and guest write passed");
            } catch (error) {
                console.error(await page.$eval("#console-status", el => el.textContent).catch(() => ""));
                throw error;
            } finally {
                await context.close();
            }
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
