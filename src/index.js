export default {
  async fetch(request, env) {
    return new Response(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#181c24">
  <title>The Long Game</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      background: radial-gradient(ellipse at center, #292e38, #181c24 75%);
      color: #cda77c;
      font-family: Georgia, serif;
      text-align: center;
    }
    main { padding: 24px; }
    svg { width: 80px; height: 96px; }
    h1 {
      font-size: clamp(24px, 5vw, 36px);
      font-weight: normal;
      letter-spacing: 0.18em;
      text-transform: uppercase;
    }
    p {
      color: #a7adb7;
      font-style: italic;
      font-size: 16px;
    }
    .footer {
      margin-top: 48px;
      font-size: 11px;
      letter-spacing: 0.2em;
      color: #777e89;
    }
  </style>
</head>
<body>
  <main>
    <svg viewBox="0 0 80 96" fill="none" stroke="currentColor">
      <path d="M40 5 L72 17 V47 Q72 73 40 90 Q8 73 8 47 V17 Z"
        stroke-width="2"/>
      <path d="M40 16 L61 25 V47 Q61 65 40 78 Q19 65 19 47 V25 Z"
        stroke-width="1"/>
      <path d="M40 29 V64 M27 43 H53" stroke-width="2"/>
    </svg>
    <h1>The Long Game</h1>
    <p>A life in progress</p>
    <div class="footer">EST. 2027</div>
  </main>
</body>
</html>`, {
      headers: {
        "Content-Type": "text/html; charset=UTF-8"
      }
    });
  }
};
