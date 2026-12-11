import type { ExtractedTable } from "@/lib/workspace/types";

type DataTableProps = {
  table: ExtractedTable;
  size?: "md" | "sm";
};

/** A table extracted from a document, shown with its structure intact. */
export function DataTable({ table, size = "md" }: DataTableProps) {
  const cell = size === "sm" ? "px-2.5 py-1.5" : "px-4 py-2.5";
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className={`w-full text-left ${size === "sm" ? "text-xs" : "text-sm"}`}>
        {table.caption && <caption className="sr-only">{table.caption}</caption>}
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            {table.columns.map((column) => (
              <th key={column} scope="col" className={`${cell} font-medium`}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-800">
          {table.rows.map((row) => (
            <tr key={row.join("|")}>
              {row.map((value, index) =>
                index === 0 ? (
                  <th key={index} scope="row" className={`${cell} font-medium`}>
                    {value}
                  </th>
                ) : (
                  <td key={index} className={`${cell} ${changeColour(value)}`}>
                    {value}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Colour signed changes (+14.6%, -3 bps) so increases and decreases stand out. */
function changeColour(value: string): string {
  if (/^\+\d/.test(value)) return "font-medium text-emerald-700";
  if (/^[-−]\d/.test(value)) return "font-medium text-red-700";
  return "";
}
