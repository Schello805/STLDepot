import { SaxesParser } from 'saxes';
import { prepare3MF } from './threeUtils.js';

// Workers have no DOMParser. Keep only the element names and attributes
// needed by the shared 3MF parser, without text nodes or DOM bookkeeping.
class Element {
  constructor(tag, parent) {
    this.localName = tag.name.split(':').pop();
    this.attributes = tag.attributes;
    this.parentElement = parent;
    this.children = [];
  }
  getAttribute(key) { return this.attributes[key] ?? null; }
  getElementsByTagName() {
    const result = [];
    const visit = node => {
      for (const child of node.children) {
        result.push(child);
        if (child.children.length) visit(child);
      }
    };
    visit(this);
    return result;
  }
  getElementsByTagNameNS(ns, name) {
    return this.getElementsByTagName().filter(node => node.localName === name);
  }
}

export class PlateXml {
  parseFromString(text) {
    const doc = new Element({ name: 'document', attributes: {} }, null);
    let node = doc;
    const parser = new SaxesParser();
    parser.on('opentag', tag => {
      const child = new Element(tag, node);
      node.children.push(child);
      node = child;
    });
    parser.on('closetag', () => { node = node.parentElement; });
    parser.write(text).close();
    doc.documentElement = doc.children[0];
    return doc;
  }
}

let build;
self.onmessage = async ({ data: { buffer, index } }) => {
  try {
    if (buffer) build = await prepare3MF(buffer, PlateXml);
    const geometry = await build(index);
    const arrays = Object.fromEntries(Object.entries(geometry.attributes).map(([name, attr]) => [name, attr.array]));
    self.postMessage({ index, arrays, userData: geometry.userData }, Object.values(arrays).map(a => a.buffer));
  } catch (error) {
    self.postMessage({ index, error: error.message });
  }
};
