// Monaco internals with no typings of their own: only what monaco.ts touches.
declare module 'monaco-editor/editor/standalone/browser/standaloneServices.js' {
  interface StorageService { store(strKey: string, objValue: unknown, intScope: number, intTarget: number): void }
  export const StandaloneServices: { get(objId: unknown): StorageService };
}
declare module 'monaco-editor/platform/storage/common/storage.js' {
  export const IStorageService: unknown;
}
declare module 'monaco-editor/languages/definitions/sql/sql.js' {
  export const language: import('monaco-editor/editor/editor.api.js').languages.IMonarchLanguage;
}
declare module 'monaco-editor/languages/definitions/pgsql/pgsql.js' {
  export const language: import('monaco-editor/editor/editor.api.js').languages.IMonarchLanguage;
}
