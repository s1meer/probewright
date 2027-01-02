// No ids on the nav anchors at all — matches a real page like
// sameerray.com.np, whose nav links are plain `<a href="#section">` with
// no id attribute (Week 5 Round 3c). "Broken link" advertises #broken
// via its own href but its default action is prevented, so clicking it
// never actually moves location.hash there — the same observable shape
// as a model clicking the wrong element.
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
  </nav>
  <section id="projects">Projects section</section>
  <section id="broken">Broken section</section>
</body>
</html>
`;
}
