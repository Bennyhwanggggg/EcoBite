type WeightRef = {
  wOffset: number;
  wShape: number[];
  scaleOffset: number;
  bOffset: number;
  bLen: number;
};

export type ConvOp = WeightRef & {
  op: 'conv';
  stride: number;
  pad: number;
  k: number;
  groups: number;
  inC: number;
  outC: number;
  act: 'relu6' | 'none';
};

export type GemmOp = WeightRef & {
  op: 'gemm';
};

export type PlanOp = { op: 'save' } | { op: 'add' } | { op: 'gap' } | ConvOp | GemmOp;

export type FoodModelPlan = {
  labels: string[];
  ops: PlanOp[];
  mean: number[];
  std: number[];
  input: number;
};
