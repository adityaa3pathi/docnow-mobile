/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Roles React Native's Android view manager accepts. Any other value throws
 * "Invalid accessibility role value" while rendering, which tears down the whole app
 * (a consult with a prescription went blank on a phone because of role "region").
 */
const ANDROID_ROLES = new Set([
    'none', 'button', 'togglebutton', 'link', 'search', 'image', 'keyboardkey', 'text', 'adjustable',
    'imagebutton', 'header', 'summary', 'alert', 'checkbox', 'combobox', 'menu', 'menubar', 'menuitem',
    'progressbar', 'radio', 'radiogroup', 'scrollbar', 'spinbutton', 'switch', 'tab', 'tablist', 'timer',
    'list', 'grid', 'pager', 'scrollview', 'horizontalscrollview', 'viewgroup', 'webview', 'drawerlayout',
    'slidingdrawer', 'iconmenu', 'toolbar', 'dropdownlist',
]);

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name: string) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
    });
}

describe('accessibility roles', () => {
    it('only uses roles Android can render', () => {
        const bad: string[] = [];
        for (const file of sourceFiles(join(process.cwd(), 'src'))) {
            const text = readFileSync(file, 'utf8');
            // accessibilityRole="x", and every quoted value inside accessibilityRole={a ? 'x' : 'y'}.
            const values = [
                ...[...text.matchAll(/accessibilityRole="([^"]+)"/g)].map((m) => m[1]),
                ...[...text.matchAll(/accessibilityRole=\{([^}]*)\}/g)].flatMap((m) =>
                    // Only values the expression can produce: a bare literal or one after ? or :.
                    [...m[1].matchAll(/(?:^|[?:])\s*(?:'([^']+)'|"([^"]+)")/g)].map((q) => q[1] ?? q[2]),
                ),
            ];
            for (const role of values) if (!ANDROID_ROLES.has(role)) bad.push(`${file}: ${role}`);
        }
        expect(bad).toEqual([]);
    });
});
