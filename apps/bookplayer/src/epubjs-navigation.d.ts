// epub.js's own TOC parser (nav and NCX alike) and page list; the package
// does not export them, so they are imported from its source and typed from
// its own declarations.
declare module "epubjs/src/navigation" {
  import Navigation from "epubjs/types/navigation";

  export default Navigation;
}

declare module "epubjs/src/pagelist" {
  import type PageList from "epubjs/types/pagelist";

  // Its declarations demand a document; with none it is an empty list.
  const PageListClass: new (xml?: XMLDocument) => PageList;
  export default PageListClass;
}
