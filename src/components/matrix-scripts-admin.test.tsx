import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { searchReleases } from "./script-releases";
import { MatrixScriptsAdmin } from "./matrix-scripts-admin";

vi.mock("@/lib/matrix-script-market", () => ({
  scriptMarket: () => ({ sql: async () => [
    { id: "quest-17229", version: "0.0.3", published_version: "0.0.3" },
    { id: "quest-999999" }, { id: "motherlode-mine" },
    ...["0.0.4", "0.0.3", "0.0.2", "0.0.1"].map(version => ({
      id: "account-builder", version, development_version: "0.0.3", published_version: "0.0.2",
    })),
    { id: "thieving", version: "0.0.1", published_version: null },
  ] }),
}));

test("release and grant labels use quest titles while actions keep signed IDs", async () => {
  const html = renderToStaticMarkup(await MatrixScriptsAdmin({ endpoint: "/test", saved: false }));
  expect(html).toContain('aria-label="Daddy&#x27;s Home 0.0.3"');
  expect(html).toContain('<option value="quest-17229">Daddy&#x27;s Home</option>');
  expect(html).toContain('name="script" value="quest-17229"');
  expect(html).toContain('<option value="motherlode-mine">motherlode mine</option>');
  expect(html).toContain('<option value="thieving">thieving</option>');
  expect(html.match(/value="grant-candidate"/g)).toHaveLength(1);
  expect(html.match(/value="revoke-candidate"/g)).toHaveLength(1);
  expect(html).toContain('value="end-development"');
  expect(html).toContain("account builder · 0.0.3");
  expect(html).toContain("woodcutting · No candidate");
  expect(html).toContain('<optgroup label="Quests">');
  expect(html).not.toContain('value="grant-test"');
  expect(html.match(/name="account"/g)).toHaveLength(2);
  expect(html.match(/name="expires"/g)).toHaveLength(2);
  expect(html.match(/<button [^>]*disabled=""[^>]*>/g)).toHaveLength(4);
  expect(html).toMatch(/quest-999999<\/h3><p [^>]*>No releases/);
});

test("published and candidate precede collapsed history with original version actions", async () => {
  const html = renderToStaticMarkup(await MatrixScriptsAdmin({ endpoint: "/test", saved: false }));
  const cards = html.match(/<article[^>]*>.*?<\/article>/g) ?? [];
  const builders = cards.filter(card => card.includes("account-builder"));
  expect(builders).toHaveLength(1);
  expect(builders[0]).toContain('value="set-artwork"');
  expect(cards.find(card => card.includes("quest-17229"))).not.toContain("set-artwork");
  const [current, history] = builders[0].split("</details>")[1].split("<details");
  expect(current).toMatch(/0\.0\.2.*Published.*withdraw.*0\.0\.3.*Candidate.*end-development.*publish/);
  expect(history.split(">")[0]).not.toContain("open");
  expect(history).toContain("Version history (2)");
  expect(history).toMatch(/name="version" value="0\.0\.4".*develop.*publish.*name="version" value="0\.0\.1".*develop.*publish/);
  expect(builders[0].match(/name="script" value="account-builder"/g)).toHaveLength(5);
  expect(cards.find(card => card.includes("thieving"))).not.toContain('value="develop"');
});

test("search accepts titles, signed IDs and versions, expanding only version matches", () => {
  const group = {
    id: "quest-17229", title: "Daddy's Home", canTest: true, customArtwork: false,
    published: "0.0.3", candidate: "0.0.4", history: ["0.0.2", "0.0.1"],
  };
  expect(searchReleases([group], " DADDY home ")).toEqual([{ group, history: group.history, expand: false }]);
  expect(searchReleases([group], "quest-17229 0.0.1")).toEqual([{ group, history: ["0.0.1"], expand: true }]);
  expect(searchReleases([group], "0.0.4")[0].group).toBe(group);
  expect(searchReleases([group], "0.0.9")).toEqual([]);
  expect(searchReleases([group], "")[0].history).toEqual(group.history);
});
