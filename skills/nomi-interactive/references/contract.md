# DIL in Nomi

PROGRAM is exactly {"source":"..."} containing a single UTF-8 DIL fragment as a JSON string. Escape quotes and newlines for JSON. Use placement before block. No HTML, script, external services, arbitrary JS, or GenUI calls.
Declare state with {@body const [x,setX] = DIL.useState(1)} and derived values with {@body const y = x*x}. Use {y}, {#if x>0}...{:else}...{/if}, {#each [1,2] as n,i}...{/each}, Math, map and reduce. Each block is self-contained.
Use <card gap={3}> with title, caption, row, col, text, box, spacer, slider, input, checkbox, button, table/table-row/table-cell, math value, or inline SVG. For a control bind value={x} onChange={setX}. Button example <button onClick={() => setX(1)}>Reset</button>. For directed graphs use <CodeBlock language="mermaid">flowchart TD\nA[Input] --> B[Output]</CodeBlock> with real line breaks in DIL.
