// No ids on the nav anchors at all — matches a real page like
// sameerray.com.np, whose nav links are plain `<a href="#section">` with
// no id attribute (Week 5 Round 3c). "Broken link" advertises #broken
// via its own href but its default action is prevented, so clicking it
// never actually moves location.hash there — the same observable shape
// as a model clicking the wrong element. "New tab link" reproduces
// sameerray.com.np's real nav markup exactly: a same-page anchor with
// target="_blank", which opens the href in a new tab instead of moving
// this page's hash (Week 5 Round 3d).
export function renderNavAnchorsPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Nav anchors</title>
</head>
<body>
  <nav>
    <a href="#projects">Projects</a>
    <a href="#broken" onclick="event.preventDefault()">Broken link</a>
    <a href="#newtab" target="_blank" rel="noopener">New tab link</a>
  </nav>
  <section id="projects">Projects section</section>
  <section id="broken">Broken section</section>
  <section id="newtab">New tab section</section>
</body>
</html>
`;
}
