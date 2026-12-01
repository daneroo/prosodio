// epub.js's own TOC parser (nav and NCX alike); the package does not export
// it, so it is imported from its source and typed from its own declarations.
declare module "epubjs/src/navigation" {
  import Navigation from "epubjs/types/navigation";

  export default Navigation;
}
