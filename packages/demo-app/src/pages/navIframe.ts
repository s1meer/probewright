export function renderNavIframePage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Off-scope iframe</title>
</head>
<body>
  <iframe id="off-scope-iframe" src="https://evil.example/"></iframe>
</body>
</html>
`;
}
