(() => {
  const VERSION = 5;
  const SIZE = VERSION * 4 + 17;
  const DATA_CODEWORDS = 108;
  const ECC_CODEWORDS = 26;

  function appendBits(bits, value, length) {
    for (let shift = length - 1; shift >= 0; shift -= 1) {
      bits.push((value >>> shift) & 1);
    }
  }

  function multiplyField(a, b) {
    let result = 0;
    while (b > 0) {
      if (b & 1) result ^= a;
      a <<= 1;
      if (a & 0x100) a ^= 0x11d;
      b >>>= 1;
    }
    return result;
  }

  function makeGenerator(degree) {
    let polynomial = [1];
    let root = 1;
    for (let exponent = 0; exponent < degree; exponent += 1) {
      const next = new Array(polynomial.length + 1).fill(0);
      for (let index = 0; index < polynomial.length; index += 1) {
        next[index] ^= polynomial[index];
        next[index + 1] ^= multiplyField(polynomial[index], root);
      }
      polynomial = next;
      root = multiplyField(root, 2);
    }
    return polynomial;
  }

  function makeCodewords(text) {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > 106) throw new Error("邀请链接过长，无法生成二维码");

    const bits = [];
    appendBits(bits, 0b0100, 4);
    appendBits(bits, bytes.length, 8);
    for (const byte of bytes) appendBits(bits, byte, 8);

    const capacity = DATA_CODEWORDS * 8;
    for (let index = 0; index < Math.min(4, capacity - bits.length); index += 1) bits.push(0);
    while (bits.length % 8) bits.push(0);

    const data = [];
    for (let offset = 0; offset < bits.length; offset += 8) {
      data.push(bits.slice(offset, offset + 8).reduce((value, bit) => (value << 1) | bit, 0));
    }
    for (let pad = 0xec; data.length < DATA_CODEWORDS; pad ^= 0xec ^ 0x11) data.push(pad);

    const generator = makeGenerator(ECC_CODEWORDS);
    const remainder = [...data, ...new Array(ECC_CODEWORDS).fill(0)];
    for (let index = 0; index < data.length; index += 1) {
      const factor = remainder[index];
      if (factor === 0) continue;
      for (let term = 0; term < generator.length; term += 1) {
        remainder[index + term] ^= multiplyField(generator[term], factor);
      }
    }
    return [...data, ...remainder.slice(DATA_CODEWORDS)];
  }

  function createMatrix(text) {
    const matrix = Array.from({ length: SIZE }, () => new Array(SIZE).fill(null));

    function setFinder(left, top) {
      for (let dy = -1; dy <= 7; dy += 1) {
        for (let dx = -1; dx <= 7; dx += 1) {
          const x = left + dx;
          const y = top + dy;
          if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
          const inFinder = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
          const dark = inFinder && (
            dx === 0 || dx === 6 || dy === 0 || dy === 6 ||
            (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)
          );
          matrix[y][x] = dark;
        }
      }
    }

    setFinder(0, 0);
    setFinder(SIZE - 7, 0);
    setFinder(0, SIZE - 7);

    for (let index = 8; index < SIZE - 8; index += 1) {
      if (matrix[6][index] === null) matrix[6][index] = index % 2 === 0;
      if (matrix[index][6] === null) matrix[index][6] = index % 2 === 0;
    }

    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        matrix[30 + dy][30 + dx] = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
      }
    }

    for (let index = 0; index <= 5; index += 1) matrix[8][index] = false;
    matrix[8][7] = false;
    matrix[8][8] = false;
    matrix[7][8] = false;
    for (let index = 0; index <= 5; index += 1) matrix[index][8] = false;
    for (let index = 0; index < 8; index += 1) matrix[8][SIZE - 1 - index] = false;
    for (let index = 8; index < 15; index += 1) matrix[SIZE - 15 + index][8] = false;
    matrix[SIZE - 8][8] = true;

    const bits = makeCodewords(text).flatMap((byte) => {
      const wordBits = [];
      appendBits(wordBits, byte, 8);
      return wordBits;
    });
    let bitIndex = 0;
    let upward = true;
    for (let right = SIZE - 1; right >= 1; right -= 2) {
      if (right === 6) right -= 1;
      for (let vertical = 0; vertical < SIZE; vertical += 1) {
        const y = upward ? SIZE - 1 - vertical : vertical;
        for (let offset = 0; offset < 2; offset += 1) {
          const x = right - offset;
          if (matrix[y][x] !== null) continue;
          let dark = bits[bitIndex] === 1;
          bitIndex += 1;
          if ((x + y) % 2 === 0) dark = !dark;
          matrix[y][x] = dark;
        }
      }
      upward = !upward;
    }

    const formatData = (0b01 << 3);
    let remainder = formatData << 10;
    for (let bit = 14; bit >= 10; bit -= 1) {
      if ((remainder >>> bit) & 1) remainder ^= 0x537 << (bit - 10);
    }
    const formatBits = ((formatData << 10) | remainder) ^ 0x5412;
    for (let bit = 0; bit <= 5; bit += 1) matrix[8][bit] = ((formatBits >>> bit) & 1) !== 0;
    matrix[8][7] = ((formatBits >>> 6) & 1) !== 0;
    matrix[8][8] = ((formatBits >>> 7) & 1) !== 0;
    matrix[7][8] = ((formatBits >>> 8) & 1) !== 0;
    for (let bit = 9; bit < 15; bit += 1) matrix[14 - bit][8] = ((formatBits >>> bit) & 1) !== 0;
    for (let bit = 0; bit < 8; bit += 1) matrix[8][SIZE - 1 - bit] = ((formatBits >>> bit) & 1) !== 0;
    for (let bit = 8; bit < 15; bit += 1) matrix[SIZE - 15 + bit][8] = ((formatBits >>> bit) & 1) !== 0;
    matrix[SIZE - 8][8] = true;
    return matrix;
  }

  window.createRoomQrSvg = (text) => {
    const matrix = createMatrix(text);
    const quietZone = 4;
    const viewSize = SIZE + quietZone * 2;
    const squares = [];
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        if (matrix[y][x]) squares.push(`M${x + quietZone} ${y + quietZone}h1v1h-1z`);
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" role="img" aria-label="扫码加入投屏房间"><path fill="#fff" d="M0 0h${viewSize}v${viewSize}H0z"/><path fill="#172033" d="${squares.join("")}"/></svg>`;
  };
})();
