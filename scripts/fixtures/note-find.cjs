const assert = require("node:assert/strict");
module.exports = async ({ win, js, until, shot }) => {
  const source = [
    "把一段**文字**和一张照片放在一起，记录沿途看到的风景。",
    "## 第一站 · 海边",
    "今天沿着海边散步。路过[灯塔](https://example.org/hidden)的时候，又看到了上次拍照的那条小路。",
    "海边的风很轻，远处可以听到汽笛。海边也有不少骑车的人。",
    "| 地点 | 时间 |\n| --- | --- |\n| 海边 | 07:30 |",
    "## 第二站 · 旧书店",
    "翻开一本旧书，里面还夹着一张明信片。  Nomi + NOMI [a.b]",
    ...Array.from({ length: 26 }, (_, i) => "散步札记 · " + (i + 1)),
    "最后一次回望海边。",
  ].join("\n\n");
  await js(`(async()=>{
    const repo=window.canvasFixture.repository("local-device"),d=await repo.load(),rev=d.revision;
    d.notes[0].title="周末散步";
    d.blocks[0].source=${JSON.stringify(source)};
    d.revision++;
    await repo.save(d,[],rev)
  })()`);
  await new Promise((r) => {
    win.webContents.once("did-finish-load", r);
    win.reload();
  });
  await until("document.querySelector('.tiptap table')");
  const press = (keyCode, modifiers = []) => {
    for (const type of ["keyDown", "keyUp"])
      win.webContents.sendInputEvent({ type, keyCode, modifiers });
  };
  const find = () => press("F", ["meta"]);
  const focused = "document.activeElement.matches('.note-find input')";
  const count = (value) =>
    until(
      "document.querySelector('.note-find-count')?.textContent===" +
        JSON.stringify(value),
    );
  const type = async (text) => {
    find();
    await until(
      focused +
        " && document.activeElement.selectionStart===0 && document.activeElement.selectionEnd===document.activeElement.value.length",
    );
    await win.webContents.insertText(text);
  };
  const revision =
    "window.canvasFixture.repository('local-device').load().then(d=>d.revision)";
  if (process.env.NOMI_FIND_PERF) {
    // A static projection keeps editor startup out of the measurements.
    await js(`(()=>{
      const doc = document.createElement("div");
      doc.className = "tiptap perf-document";
      doc.innerHTML = "<p>第一处唯一关键字</p>" + "<p>散步时看到海边的灯塔。<b>海边</b>的街道有很多商店。海边风光，海边公园。海边日落，海边日出。</p>".repeat(3000);
      document.querySelector(".writing-article").append(doc);
      doc.getBoundingClientRect();
    })()`);
    find();
    await until(focused);
    for (const [term, total] of [
      ["唯一关键字", 1],
      ["海边", 18006],
      ["公园", 3000],
      ["散步札记", 26],
    ]) {
      await js(`(()=>{
        const input = document.activeElement;
        input.select();
        const data = new DataTransfer();
        data.setData('text/plain',${JSON.stringify(term)});
        window.measurement = {start:performance.now()};
        input.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));
        const m = window.measurement;
        if (${JSON.stringify(term)}==="散步札记") {
          const spinner = document.createElement("button");
          document.querySelector(".writing-article").append(spinner);
          const timer = setInterval(()=>{spinner.textContent=String(performance.now());}, 20);
          setTimeout(()=>clearInterval(timer), 800);
        }
        const obs = new MutationObserver(()=>{
          m.feedback ??= performance.now()-m.start;
          if(document.querySelector(".note-find-count")?.textContent === "1 / ${total}" && CSS.highlights.get("nomi-current")?.values().next().value?.toString()===${JSON.stringify(term)}){
            m.count = performance.now()-m.start;
            obs.disconnect();
            requestAnimationFrame(()=>requestAnimationFrame(()=>{m.paint=performance.now()-m.start;}));
          }
        });
        obs.observe(document.querySelector(".note-find"),{subtree:true,childList:true,characterData:true});
      })()`);
      await win.webContents.insertText(term);
      await until("!!window.measurement.paint");
      const stats = await js(`(()=>{
        const {feedback,count,paint}=window.measurement;
        return {feedback,count,paint,ranges:CSS.highlights.get("nomi-find")?.size};
      })()`);
      console.log(term, stats);
      assert.ok(stats.count < 500, "Control updates must not starve a paste");
      if (total > 256)
        assert.ok(
          stats.ranges < 256,
          "Offscreen results should not allocate live ranges",
        );
    }
    // Navigate through a dense set, then scroll without changing the current hit.
    await type("海边");
    press("Return", ["shift"]);
    await count("18006 / 18006");
    await until(`Array.from(CSS.highlights.get("nomi-find")).some(r=>
      r.startContainer.parentElement.closest('p')===document.querySelector('.perf-document > p:last-child'))`);
    await js("document.querySelector('.notes-scroll').scrollTop=0");
    await until(`Array.from(CSS.highlights.get("nomi-find")).some(r=>
      r.startContainer.parentElement.closest('h2'))`);
    await count("18006 / 18006");
    await js(`(()=>{
      const para=document.createElement("p");
      para.textContent="云朵和灯塔倒映在水中。".repeat(4500);
      document.querySelector(".perf-document").append(para);
    })()`);
    await type("云朵");
    await count("1 / 4500");
    await until("CSS.highlights.get('nomi-find')?.size>0");
    assert.ok(await js("CSS.highlights.get('nomi-find').size<512"));
    press("Return", ["shift"]);
    await count("4500 / 4500");
    await until(
      "Array.from(CSS.highlights.get('nomi-find')).some(r=>r.startOffset>49000)",
    );
    // Rapid changes must cancel unfinished work, including queued navigation.
    await type("灯塔");
    await type("唯一关键字");
    await count("1 / 1");
    await js("new Promise(r=>setTimeout(r,200))");
    await count("1 / 1");
    assert.equal(
      await js("Array.from(CSS.highlights.get('nomi-current'))[0].toString()"),
      "唯一关键字",
    );
    press("Escape");
    await until(
      "!CSS.highlights.has('nomi-find') && !CSS.highlights.has('nomi-current')",
    );
    console.log("Find in long notes: PASS");
    return;
  }
  const before = await js(revision);
  await js("document.querySelector('.tiptap').focus()");
  find();
  await until(focused);
  await shot("find-empty");
  await win.webContents.insertText("海边");
  await count("1 / 6");
  assert.equal(await js("CSS.highlights.get('nomi-find').size"), 6);
  await js(
    "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))",
  );
  await count("1 / 6");
  press("Return");
  await count("2 / 6");
  await shot("find");
  press("Return", ["shift"]);
  await count("1 / 6");
  press("Return", ["shift"]);
  await count("6 / 6");
  assert.ok(
    await js(
      "document.querySelector('.notes-scroll').scrollTop>100 && Array.from(CSS.highlights.get('nomi-current'))[0].getBoundingClientRect().top<innerHeight",
    ),
  );
  await js("document.querySelectorAll('.note-find button')[1].click()");
  await count("1 / 6");
  await type("段文字和");
  await count("1 / 1");
  assert.equal(
    await js("Array.from(CSS.highlights.get('nomi-current'))[0].toString()"),
    "段文字和",
  );
  await type("札记");
  press("Return");
  await count("2 / 26");
  await type("nomi");
  await count("1 / 2");
  await type("[a.b]");
  await count("1 / 1");
  await type("从公式到直觉");
  await count("0 / 0");
  assert.ok(
    await js(
      "document.querySelector('.note-find button').disabled && !CSS.highlights.has('nomi-find')",
    ),
  );
  await type("hidden");
  await count("0 / 0");
  await type("周末");
  await count("1 / 1");
  await until("CSS.highlights.get('nomi-current')?.size===1");
  await shot("find-title");
  press("Escape");
  await until(
    "!document.querySelector('.note-find') && !CSS.highlights.has('nomi-current') && document.activeElement.matches('.tiptap')",
  );
  await js(
    "(()=>{const t=document.querySelector('.tiptap strong').firstChild; window.getSelection().setBaseAndExtent(t,0,t,2)})()",
  );
  find();
  await count("1 / 1");
  assert.equal(await js("document.activeElement.value"), "文字");
  await js("document.documentElement.dataset.theme='dark'");
  win.setSize(655, 660);
  await type("海边");
  await count("1 / 6");
  await shot("find-dark");
  // With the auto-collapsed sidebar, the first two title glyphs at 655px
  // end before the find bar. Use the minimum window to exercise overlap.
  win.setSize(480, 660);
  await until("innerWidth === 480");
  await type("周末");
  await count("1 / 1");
  assert.ok(
    await js("document.querySelector('.note-find[data-bottom]')!==null"),
  );
  await js("document.querySelector('.note-find button:last-child').click()");
  await until("!document.querySelector('.note-find')");
  press("F", ["control"]);
  await until(focused);
  await win.webContents.insertText("海边");
  await count("1 / 6");
  assert.ok(
    await js(
      "document.querySelector('.note-find').getBoundingClientRect().right<=innerWidth",
    ),
  );
  assert.equal(await js(revision), before);
  await js(`(()=>{
    const pane=document.querySelector('.notes-scroll');
    pane.scrollTop=pane.scrollHeight;
    window.previousHighlight=CSS.highlights.get('nomi-current');
    document.querySelector('.writing-article').dispatchEvent(new Event('input'));
  })()`);
  await until("CSS.highlights.get('nomi-current')!==window.previousHighlight");
  assert.ok(await js("document.querySelector('.notes-scroll').scrollTop>100"));
  await js(`(()=>{
    const editor=document.querySelector('.tiptap');
    editor.focus();
    window.getSelection().collapse(editor.querySelector('p').firstChild,0);
  })()`);
  await win.webContents.insertText("海边");
  await count("1 / 7");
  assert.ok(await js("document.activeElement.matches('.tiptap')"));
  await until("document.querySelector('[data-save-state=saved]')");
  await js("location.hash='/notes?note=collection.math'");
  await until(
    "document.querySelector('[data-search-note=\"collection.math\"]') && !document.querySelector('.note-find') && !CSS.highlights.has('nomi-find')",
  );
  console.log("Find in note: PASS");
};
