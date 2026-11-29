import { PrivateFile } from './PrivateFile.js';

export class PrivateJSON
{
  private readonly file: PrivateFile;

  constructor(path: string)
  {
    this.file = new PrivateFile(path);
  }

  get exists(): boolean
  {
    return this.file.exists;
  }

  read<T>(): T
  {
    return JSON.parse(this.file.read()) as T;
  }

  write(value: unknown): void
  {
    this.file.write(JSON.stringify(value, null, 2));
  }
}
