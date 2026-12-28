/** An error's text without these folders: no path leaves the server. */
export function withoutFolders(
  text: string,
  folders: ReadonlyArray<string>,
): string {
  return folders.reduce((rest, dir) => rest.replaceAll(`${dir}/`, ""), text);
}
