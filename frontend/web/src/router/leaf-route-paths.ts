/** Path layout for wrapping a first-level menu leaf in a Layout route. */
export interface FirstLevelLeafPaths {
  parentPath: string;
  childPath: string;
  redirect?: string;
}

export function firstLevelLeafPaths(path: string): FirstLevelLeafPaths {
  const fullPath = path.startsWith("/") ? path : `/${path}`;
  const firstSegment = fullPath.replace(/^\//, "").split("/")[0] ?? "";
  const parentPath = `/${firstSegment}`;
  const childPath = fullPath.slice(parentPath.length).replace(/^\/+/, "");

  return {
    parentPath,
    childPath,
    redirect: childPath ? fullPath : undefined,
  };
}
