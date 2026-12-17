/* ============================================================
   行路 · 地图数据
   ------------------------------------------------------------
   想改内容，只改这个文件就行：
   - title：右侧面板的大标题
   - region：地区（显示在照片上方的小字）
   - note：那一站的几句话
   - tags：标签，可留空数组
   - photos：照片路径数组，第一张会作为封面；换成自己的图时
     把图片放进 pictures/ 或 pictures/carousel/ 再改这里
   - placeholderPhotos：true 表示这还是借来的占位图。换成自己的
     照片后，把它改成 false（或删掉这一行），面板上的
     「占位图 · 待替换」提示就会自动消失。
   ============================================================ */
window.TRAVEL_PROVINCES = [
  {
    name: "江苏",
    title: "江苏 · 徐州",
    region: "华东",
    note: "云龙山上的索道，晃晃悠悠地过了半座城。",
    tags: ["徐州", "云龙山"],
    photos: ["pictures/carousel/徐州云龙山索道.jpg"],
    placeholderPhotos: false
  },
  {
    name: "上海",
    title: "上海",
    region: "华东",
    note: "这一站的照片还没整理出来，先借一张别处的来占位。",
    tags: ["待补照片"],
    photos: ["pictures/carousel/柳叶湖.jpg"],
    placeholderPhotos: true
  },
  {
    name: "山东",
    title: "山东",
    region: "华东",
    note: "这一站的照片还没整理出来，先借一张别处的来占位。",
    tags: ["待补照片"],
    photos: ["pictures/carousel/登顶驼峰.jpg"],
    placeholderPhotos: true
  },
  {
    name: "安徽",
    title: "安徽",
    region: "华东",
    note: "这一站的照片还没整理出来，先借一张别处的来占位。",
    tags: ["待补照片"],
    photos: ["pictures/carousel/石家庄正定城墙.jpg"],
    placeholderPhotos: true
  },
  {
    name: "重庆",
    title: "重庆 · 乌江",
    region: "西南",
    note: "和舅舅一起去的，山和水都记在照片里。",
    tags: ["乌江", "和舅舅"],
    photos: [
      "pictures/carousel/重庆乌江.jpg",
      "pictures/carousel/重庆和舅舅.jpg"
    ],
    placeholderPhotos: false
  },
  {
    name: "山西",
    title: "山西",
    region: "华北",
    note: "这一站的照片还没整理出来，先借一张别处的来占位。",
    tags: ["待补照片"],
    photos: ["pictures/carousel/石家庄正定古塔.jpg"],
    placeholderPhotos: true
  },
  {
    name: "陕西",
    title: "陕西 · 西安",
    region: "西北",
    note: "钟楼底下走过，也进陕西大剧院听了一场曲。",
    tags: ["西安", "钟楼", "陕西大剧院"],
    photos: [
      "pictures/carousel/钟楼.jpg",
      "pictures/carousel/陕西大剧院听曲.jpg"
    ],
    placeholderPhotos: false
  },
  {
    name: "河北",
    title: "河北 · 石家庄",
    region: "华北",
    note: "正定古塔、正定城墙，还有驼峰——最后真的登顶了。",
    tags: ["石家庄", "正定", "驼峰"],
    photos: [
      "pictures/carousel/石家庄驼峰.jpg",
      "pictures/carousel/石家庄正定城墙.jpg",
      "pictures/carousel/石家庄正定古塔.jpg",
      "pictures/carousel/登顶驼峰.jpg"
    ],
    placeholderPhotos: false
  },
  {
    name: "湖南",
    title: "湖南 · 长沙与常德",
    region: "华中",
    note: "橘子洲头吹了风，柳叶湖边慢慢走了一圈。",
    tags: ["长沙", "常德"],
    photos: [
      "pictures/carousel/橘子洲头.jpg",
      "pictures/carousel/柳叶湖.jpg"
    ],
    placeholderPhotos: false
  },
  {
    name: "北京",
    title: "北京",
    region: "华北",
    note: "这一站的照片还没整理出来，先借一张别处的来占位。",
    tags: ["待补照片"],
    photos: ["pictures/carousel/钟楼.jpg"],
    placeholderPhotos: true
  },
  {
    name: "天津",
    title: "天津",
    region: "华北",
    note: "这一站的照片还没整理出来，先借一张别处的来占位。",
    tags: ["待补照片"],
    photos: ["pictures/carousel/陕西大剧院听曲.jpg"],
    placeholderPhotos: true
  },
  {
    name: "浙江",
    title: "浙江",
    region: "华东",
    note: "这一站的照片还没整理出来，先借一张别处的来占位。",
    tags: ["待补照片"],
    photos: ["pictures/carousel/橘子洲头.jpg"],
    placeholderPhotos: true
  }
];
