// Run before the generated main script, including its app.whenReady() handlers.
// A hidden BrowserWindow can still receive Chromium input and paint screenshots.
const { app } = require("electron");
if (process.platform === "darwin") app.setActivationPolicy("prohibited");

function failActivation() {
  console.error(
    "Background Electron test displayed or focused a native window",
  );
  app.exit(1);
}
app.on("browser-window-focus", failActivation);
app.on("browser-window-created", (_, win) => {
  win.on("show", failActivation);
  if (win.isVisible() || win.isFocused()) failActivation();
});
app.whenReady().then(() => {
  if (process.platform === "darwin" && app.isActive()) failActivation();
});

require(process.argv[2]);
