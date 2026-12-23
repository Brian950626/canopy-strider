/** Made by plugins/assetFiles.ts. */
declare module 'virtual:asset-files' {
  /** The pictures in `public/assets/`: path under it -> a version that changes with the file. */
  const files: Readonly<Record<string, string>>;
  export default files;
}
