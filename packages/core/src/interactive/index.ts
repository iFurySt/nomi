import {
  parseInteractiveProgram,
  type InteractiveProgram,
} from "../dil/program.mjs";
export * from "../dil/program.mjs";

// Old snapshots and sync records keep their original JSON. Never run it.
export type StoredInteractiveProgram =
  | InteractiveProgram
  | {
      schema: string;
      source?: never;
      [key: string]: unknown;
    };

export function readableInteractiveProgram(
  input: unknown,
): InteractiveProgram | undefined {
  if (!input || typeof input !== "object") return;
  try {
    return parseInteractiveProgram(input);
  } catch {
    return;
  }
}

export const temperatureProgram = {
  source: `{@body const [temperature, setTemperature] = DIL.useState(1)}
{@body const weights = [3,2,1].map(x => Math.exp(x / temperature))}
{@body const total = weights.reduce((sum, x) => sum + x, 0)}
<card gap={3}>
  <title>温度与概率</title>
  <row><label>温度</label><spacer/><text tabularNums>{temperature.toFixed(1)}</text></row>
  <slider label="温度" min={0.1} max={3} step={0.1} value={temperature} onChange={setTemperature}/>
  <row gap={2}>
    {#each weights as w, i}
      <box flex={1} background="surface-secondary" radius="md" padding={2}>
        <caption>{["A","B","C"][i]}</caption>
        <text tabularNums>{(100*w/total).toFixed(1)}%</text>
      </box>
    {/each}
  </row>
  <button variant="soft" onClick={() => setTemperature(1)}>重置</button>
</card>`,
};
