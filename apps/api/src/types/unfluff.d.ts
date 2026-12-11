declare module 'unfluff' {
  type UnfluffResult = {
    text?: string;
    [key: string]: unknown;
  };

  export default function unfluff(html: string): UnfluffResult;
}

