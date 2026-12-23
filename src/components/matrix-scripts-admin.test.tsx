import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MatrixScriptsAdmin } from "./matrix-scripts-admin";

vi.mock("@/lib/matrix-script-market", () => ({
  scriptMarket: () => ({ sql: async () => [
    { id: "quest-17229", version: "0.0.3", published_version: "0.0.3" },
    { id: "quest-999999" }, { id: "motherlode-mine" },
    { id: "thieving", version: "0.0.1", published_version: null },
  ] }),
}));

test("release and grant labels use quest titles while actions keep signed IDs", async () => {
  const html = renderToStaticMarkup(await MatrixScriptsAdmin({ endpoint: "/test", saved: false }));
  expect(html).toContain("<span>Daddy&#x27;s Home 0.0.3");
  expect(html).toContain('<option value="quest-17229">Daddy&#x27;s Home</option>');
  expect(html).toContain('name="script" value="quest-17229"');
  expect(html).toContain('<option value="motherlode-mine">motherlode mine</option>');
  expect(html).toContain('<option value="thieving">thieving</option>');
  expect(html).toContain("<span>quest-999999 has no releases");
});
