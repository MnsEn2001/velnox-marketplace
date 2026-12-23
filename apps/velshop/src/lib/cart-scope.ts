/** Never render or persist one owner's server cart as another account/guest. */
export function canShowCart(authLoading:boolean,loadedOwner:string|null,activeOwner:string|null){
 return !authLoading&&loadedOwner===activeOwner;
}
export function canPersistGuestCart(authLoading:boolean,authenticated:boolean,loadedOwner:string|null,activeOwner:string|null){
 return !authLoading&&!authenticated&&loadedOwner===null&&activeOwner===null;
}
