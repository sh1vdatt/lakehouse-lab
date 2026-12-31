import { useState } from 'react';
import { advise } from '../engine/advice';
import type { AdvisorInput, Platform, QueryPattern, WritePattern } from '../engine/advice';

const GB = 1024 ** 3;

const PLATFORMS: Record<Platform, string> = {
  oss: 'Open-source Delta',
  fabric: 'Microsoft Fabric',
  databricksManaged: 'Databricks, managed table',
  databricksExternal: 'Databricks, external table',
};
const WRITES: Record<WritePattern, string> = {
  daily: 'One big load a day, or less',
  frequent: 'Many small loads, or streaming',
  upserts: 'Regular updates, deletes or merges',
};
const QUERIES: Record<QueryPattern, string> = {
  everything: 'Read most of the table',
  oneFilter: 'Filter on one column',
  twoFilters: 'Filter on two different columns',
};

/** `known` comes from an imported log. */
export function AdvisorPage({ known }: { known?: { tableBytes: number; fileCount: number } | undefined }) {
  const [platform, setPlatform] = useState<Platform>('fabric');
  const [gigabytes, setGigabytes] = useState(known ? String(Number((known.tableBytes / GB).toPrecision(3))) : '100');
  const [files, setFiles] = useState(known ? String(known.fileCount) : '20000');
  const [days, setDays] = useState('7');
  const [writePattern, setWritePattern] = useState<WritePattern>('frequent');
  const [queryPattern, setQueryPattern] = useState<QueryPattern>('oneFilter');

  const input: AdvisorInput = {
    platform,
    tableBytes: Number(gigabytes) * GB,
    fileCount: Math.round(Number(files)),
    writePattern,
    queryPattern,
    historyDays: Math.round(Number(days)),
  };
  const isValid = input.tableBytes > 0 && input.fileCount >= 1 && input.historyDays >= 0 && days !== '' && [input.tableBytes, input.fileCount, input.historyDays].every(Number.isFinite);

  return (
    <main className="page narrow">
      <h1>Advisor</h1>
      <p>Describe a real table. You get advice, with the reason and the price of each step.</p>
      {known && <p className="result">Size and file count come from the log you opened.</p>}
      <form className="form" onSubmit={(event) => event.preventDefault()}>
        <Choice id="platform" label="Platform" value={platform} options={PLATFORMS} onChange={setPlatform} />
        <NumberField id="size" label="Table size in GB" value={gigabytes} onChange={setGigabytes} />
        <NumberField id="files" label="Number of files in use" value={files} onChange={setFiles} />
        <Choice id="writes" label="How it is written" value={writePattern} options={WRITES} onChange={setWritePattern} />
        <Choice id="queries" label="How it is queried" value={queryPattern} options={QUERIES} onChange={setQueryPattern} />
        <NumberField id="days" label="Days of history you need" value={days} onChange={setDays} />
      </form>
      <p className="note">Not sure about size and files? Run DESCRIBE DETAIL on the table and look at sizeInBytes and numFiles.</p>
      <h2>Advice</h2>
      {isValid ? (
        <ol className="advice">
          {advise(input).map((item) => (
            <li key={item.topic}>
              <h3>{item.topic}</h3>
              <p>
                <strong>{item.advice}</strong>
              </p>
              <dl>
                <dt>Why</dt>
                <dd>{item.reason}</dd>
                <dt>What it costs</dt>
                <dd>{item.cost}</dd>
                <dt>Applies to</dt>
                <dd>
                  {item.platform} (<a href={item.link}>source</a>)
                </dd>
              </dl>
            </li>
          ))}
        </ol>
      ) : (
        <p role="alert">Enter a size above 0, at least 1 file, and 0 or more days.</p>
      )}
      <p className="note">These are rules of thumb based on public documentation, not a measurement of your table. Test on a copy first.</p>
    </main>
  );
}

function Choice<T extends string>({ id, label, value, options, onChange }: { id: string; label: string; value: T; options: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {(Object.entries(options) as [T, string][]).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

function NumberField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" inputMode="decimal" min={0} step="any" value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}
