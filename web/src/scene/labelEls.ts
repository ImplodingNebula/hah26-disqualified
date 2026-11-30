// DOM elements of the labels, shared between the React layer that creates
// them and the in-canvas projector that moves them every frame.
export const nodeEls = new Map<string, HTMLDivElement>()
export const levelEls = new Map<number, HTMLDivElement>()
