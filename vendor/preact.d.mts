// Déclarations minimales pour la vérification des types (le JS vendorisé n'est pas vérifié).
export interface Context<T> { Provider: any; Consumer: any; displayName?: string; }
export function h(type: any, props?: any, ...children: any[]): any;
export function createElement(type: any, props?: any, ...children: any[]): any;
export function render(vnode: any, parent: Element | DocumentFragment): void;
export function hydrate(vnode: any, parent: Element | DocumentFragment): void;
export const Fragment: any;
export function createContext<T>(value: T): Context<T>;
export function createRef<T = any>(): { current: T | null };
export function cloneElement(vnode: any, props?: any, ...children: any[]): any;
export function toChildArray(children: any): any[];
export function isValidElement(v: any): boolean;
export const options: any;
export class Component<P = any, S = any> {
  constructor(props?: P, context?: any);
  props: P; state: S; context: any;
  setState(s: Partial<S> | ((prev: S, props: P) => Partial<S> | null) | null, cb?: () => void): void;
  forceUpdate(cb?: () => void): void;
  render(props?: P, state?: S, context?: any): any;
  componentDidMount?(): void; componentWillUnmount?(): void; componentDidCatch?(error: any, info?: any): void;
  static getDerivedStateFromError?(error: any): any;
}
