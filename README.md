# NotebookLM Panel Position Adjuster

Browser extension for Google NotebookLM that lets you reorder the three main panels:

- Source
- Chat
- Studio

It keeps NotebookLM's built-in panel resizing behavior intact and only changes panel position/order.

## Features

- Drag-and-drop reorder control for Source / Chat / Studio
- Drag-and-swap directly on panels via mouse handles
- Persistent order (saved via extension storage)
- Auto re-apply on NotebookLM UI re-renders
- Lightweight floating control you can move and collapse

## Install (Load unpacked)

1. Open your browser extensions page (`chrome://extensions` in Chrome/Edge).
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project folder.

## Usage

1. Open a NotebookLM notebook page.
2. Use the floating **Panel Position** widget in the bottom-right.
3. Drag list items to set panel order, or drag a panel's **Swap** handle onto another panel.
4. Example: move **Source** to index `2` to place it in the center.

## Notes

- This extension focuses on **position reordering** only.
- NotebookLM still handles panel width/size adjustment itself.
- If NotebookLM changes DOM structure significantly, selector heuristics may need updates in `content.js`.
