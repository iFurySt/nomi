module.exports = ({ win, js }) => {
  const mouse = async (target, click = false) => {
    const point = await js(`(()=>{
      const el=${target};
      if (!el?.offsetHeight) throw Error("No visible target: " + ${JSON.stringify(target)});
      const r=el.getBoundingClientRect();
      return {x:Math.round(r.left+Math.min(12,r.width/2)),y:Math.round(r.top+r.height/2)};
    })()`);
    const send = (type) =>
      win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
        type,
        ...point,
        button: type === "mouseMoved" ? "none" : "left",
        buttons: type === "mousePressed" ? 1 : 0,
        clickCount: type === "mouseMoved" ? 0 : 1,
      });
    await send("mouseMoved");
    if (click) {
      await send("mousePressed");
      await send("mouseReleased");
    }
    await js(
      "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
    );
  };
  return mouse;
};
