/** Client-side rendering window; the input still contains every filtered row. */
export function tablePage(total:number,requested:number,size=50){
 const count=Math.max(1,Math.ceil(total/size));
 const page=Math.min(count,Math.max(1,Math.trunc(requested)||1));
 const start=(page-1)*size;
 const end=Math.min(total,start+size);
 return {page,count,start,end};
}
