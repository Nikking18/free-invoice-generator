import React from 'react';
import { Link, Text, View } from '@react-pdf/renderer';

export const WATERMARK_TEXT = 'freeinvoice.live';
export const WATERMARK_FOOTER = 'Created with freeinvoice.live · Sign up free to remove this';

/**
 * Guest watermark, drawn into the PDF on the server so it cannot be removed in the browser.
 * `fixed` repeats it on every page.
 */
export function Watermark() {
  return (
    <>
      <View
        fixed
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text
          style={{
            fontSize: 64,
            fontWeight: 700,
            color: '#0F172A',
            opacity: 0.055,
            transform: 'rotate(-30deg)',
          }}
        >
          {WATERMARK_TEXT}
        </Text>
      </View>
      <View fixed style={{ position: 'absolute', bottom: 14, left: 0, right: 0, alignItems: 'center' }}>
        <Link src="https://www.freeinvoice.live" style={{ fontSize: 8, color: '#64748B', textDecoration: 'none' }}>
          {WATERMARK_FOOTER}
        </Link>
      </View>
    </>
  );
}
