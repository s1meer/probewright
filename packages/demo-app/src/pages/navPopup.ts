export function renderNavPopupPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Off-scope popup</title>
</head>
<body>
  <button id="popup-button" type="button" onclick="window.open('https://evil.example/', '_blank')">Open popup</button>
</body>
</html>
`;
}
