/* Tiền là BigInt. JSON không hỗ trợ BigInt nên API trả số tiền dạng chuỗi ("1500000") để không mất chính xác. */
declare global {
  interface BigInt {
    toJSON(): string;
  }
}
BigInt.prototype.toJSON = function (this: bigint) {
  return this.toString();
};
export {};
