export type Messages = Readonly<Record<string, string>>;
type Values = Readonly<Record<string, string | number>>;

// The English source is the fallback. Only pass UI copy to this function.
// User content, generated artifacts and identifiers must remain untouched.
export function translator(messages?: Messages) {
    return (source: string, values?: Values): string => {
        const pattern = messages && Object.hasOwn(messages, source) ? messages[source] : source;
        if (!values) return pattern;
        return pattern.replace(/\{(\w+)\}/g, (key, name: string) =>
            Object.hasOwn(values, name) ? String(values[name]) : key,
        );
    };
}

export type Translate = ReturnType<typeof translator>;
