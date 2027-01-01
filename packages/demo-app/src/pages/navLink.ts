export function renderNavLinkPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Off-scope link</title>
</head>
<body>
  <a id="off-scope-link" href="https://evil.example/">Off-scope link</a>
</body>
</html>
`;
}
