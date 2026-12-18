// Single-flight autosave. Relative ordering is local, the API version protects remote edits.
export class SaveQueue {
  constructor(write, notify=()=>{}, delay=600) {
    this.write=write;
    this.notify=notify;
    this.delay=delay;
    this.bind({id:null,version:0,document:null});
  }
  bind(row) {
    if (this.flight) throw new Error('保存还未完成');
    clearTimeout(this.timer);
    this.row=row;
    this.edits=0;
    this.persisted=0;
    this.failure=null;
  }
  get dirty() {return this.edits!==this.persisted;}
  get conflict() {return [404,409].includes(this.failure?.status);}
  touch() {
    this.edits++;
    clearTimeout(this.timer);
    if (!this.conflict) {
      this.failure=null;
      this.timer=setTimeout(()=>this.flush().catch(()=>{}),this.delay);
    }
    this.notify();
  }
  async flush() {
    clearTimeout(this.timer);
    if (this.conflict) throw this.failure;
    if (this.flight) return this.flight;
    if (!this.dirty) return;
    this.failure=null;
    this.flight=this.drain().catch(error=>{
      this.failure=error;
      clearTimeout(this.timer);
      throw error;
    }).finally(()=>{this.flight=null;this.notify();});
    this.notify();
    return this.flight;
  }
  async drain() {
    while (this.dirty) {
      const sent=this.edits;
      const result=await this.write(this.row.id,this.row.version,structuredClone(this.row.document));
      this.row.version=result.version;
      this.row.changed=result.changed;
      this.persisted=sent;
      // Never replace the live document with the echoed, potentially stale snapshot.
    }
  }
}
