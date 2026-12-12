/** @type {import('./_venera_.js')} */
class ManWaBa extends ComicSource {
  // Note: The fields which are marked as [Optional] should be removed if not used

  // name of the source
  name = "漫蛙吧";

  // unique id of the source
  key = "manwaba";

  version = "1.0.9-debug1";

  minAppVersion = "1.4.0";

  // update url
  url = "https://cdn.jsdelivr.net/gh/moonskycake/venera-next@main/manwaba.js";

  // 接口域名：mwuu.cc 已停用（部分网络 DNS 直接失败，其余会 301 跳到 manwaxu.cc）
  // 这里保留候选列表 + 自动切换，站点再换域名时只需在设置里改一项。
  static defaultApiHost = "manwacs.cc";

  static apiHostCandidates = ["manwacs.cc", "manwaxu.cc", "mwuu.cc"];

  // 图片源（接口要求显式传入，站点换图床时需要改这里）
  static defaultImageSource = "https://tu.mhttu.cc";

  get apiHost() {
    return this._apiHost || this.loadSetting("api_host") || ManWaBa.defaultApiHost;
  }

  get api() {
    return `https://${this.apiHost}/api`;
  }

  get imageSource() {
    return this.loadSetting("image_source") || ManWaBa.defaultImageSource;
  }

  // 封面/图片域名修正：接口返回的封面在 svip.mwtuwu.cc（单 IP 直连，大陆网络常加载失败），
  // 同一路径在 tu.mhttu.cc（Cloudflare）上同样可用，默认改到那里。
  static imageHostAliases = [
    "svip.mwtuwu.cc",
    "svip.mhttu.cc",
    "tu.mwtuwu.cc",
    "www.mwtuwu.cc",
    // 分类页的封面直接给了裸 IP + 端口（52.128.238.250:5367），同一路径在
    // tu.mhttu.cc 上可用，统一改写到那里
    "52.128.238.250:5367",
  ];

  // 图片被站点加密：AES-256-CBC，key = BaseUtil.AES_KEY（/static/assets/js/base.js），
  // 文件前 16 字节是 IV，其余是密文；官方前端也是先判魔数、不是图片才解密。
  static aesKey = "0B6666A0-BB59-1381-B746-a0E4C9AC";

  static isPlainImage(view) {
    return (
      (view[0] === 0xff && view[1] === 0xd8) ||
      (view[0] === 0x89 && view[1] === 0x50) ||
      (view[0] === 0x47 && view[1] === 0x49) ||
      (view[0] === 0x52 && view[1] === 0x49 && view[2] === 0x46 && view[3] === 0x46)
    );
  }

  // 入参/出参都是 ArrayBuffer
  decryptImageBytes(bytes) {
    let u8;
    if (bytes instanceof ArrayBuffer) {
      u8 = new Uint8Array(bytes);
    } else if (bytes && bytes.buffer) {
      u8 = new Uint8Array(bytes.buffer);
    } else {
      return bytes;
    }
    if (u8.length < 32) return bytes;
    if (ManWaBa.isPlainImage(u8)) return bytes;

    let iv = u8.slice(0, 16).buffer;
    let data = u8.slice(16).buffer;
    let decrypted = Convert.decryptAesCbc(
      data,
      Convert.encodeUtf8(ManWaBa.aesKey),
      iv
    );
    if (!decrypted) return bytes;

    let out =
      decrypted instanceof ArrayBuffer
        ? new Uint8Array(decrypted)
        : new Uint8Array(decrypted.buffer || decrypted);
    // Convert 的 AES 接口不去 padding，这里手动去 PKCS7
    let pad = out[out.length - 1];
    if (pad > 0 && pad <= 16 && pad <= out.length) {
      let valid = true;
      for (let i = out.length - pad; i < out.length; i++) {
        if (out[i] !== pad) {
          valid = false;
          break;
        }
      }
      if (valid) {
        out = out.slice(0, out.length - pad);
      }
    }
    if (!ManWaBa.isPlainImage(out)) return bytes;
    return out.buffer;
  }

  fixImageUrl(url) {
    if (!url) return url;
    let host = this.loadSetting("cover_host") || "tu.mhttu.cc";
    let result = String(url);
    for (let alias of ManWaBa.imageHostAliases) {
      if (alias === host) continue;
      result = result.split(`//${alias}/`).join(`//${host}/`);
    }
    return result;
  }

  settings = {
    api_host: {
      title: "接口域名",
      type: "select",
      options: [
        { value: "manwacs.cc" },
        { value: "manwaxu.cc" },
        { value: "mwuu.cc" },
      ],
      default: "manwacs.cc",
    },
    image_source: {
      title: "图床地址",
      type: "select",
      options: [
        { value: "https://tu.mhttu.cc" },
      ],
      default: "https://tu.mhttu.cc",
    },
    cover_host: {
      title: "封面域名",
      type: "select",
      options: [
        { value: "tu.mhttu.cc", text: "tu.mhttu.cc (Cloudflare)" },
        { value: "svip.mwtuwu.cc", text: "svip.mwtuwu.cc (直连)" },
      ],
      default: "tu.mhttu.cc",
    },
  };


  init() {
    /**
     * Sends an HTTP request.
     * @param {string} url - The URL to send the request to.
     * @param {string} method - The HTTP method (e.g., GET, POST, PUT, PATCH, DELETE).
     * @param {Object} params - The query parameters to include in the request.
     * @param {Object} headers - The headers to include in the request.
     * @param {string} payload - The payload to include in the request.
     * @returns {Promise<Object>} The response from the request.
     */
    // 统一请求入口：传入的完整 URL 会被替换成当前可用域名，失败时自动换域名重试
    this.fetchJson = async (
      url,
      { method = "GET", params, headers, payload } = {}
    ) => {
      let path = String(url).replace(/^https:\/\/[^/]+\/api/, "");
      let query = "";
      if (params) {
        query =
          "?" +
          Object.keys(params)
            .filter((k) => params[k] !== undefined && params[k] !== null)
            .map((k) => `${k}=${encodeURIComponent(params[k])}`)
            .join("&");
      }
      let hosts = [];
      let add = (h) => {
        if (h && hosts.indexOf(h) < 0) hosts.push(h);
      };
      add(this._apiHost);
      add(this.loadSetting("api_host") || ManWaBa.defaultApiHost);
      for (let h of ManWaBa.apiHostCandidates) add(h);

      let last = "";
      for (let host of hosts) {
        let res;
        try {
          res = await Network.sendRequest(
            method,
            `https://${host}/api${path}${query}`,
            headers,
            payload
          );
        } catch (e) {
          last = `${host}: ${e}`;
          continue;
        }
        if (res.status === 200) {
          this._apiHost = host;
          return JSON.parse(res.body);
        }
        last = `${host}: ${res.status}`;
      }
      throw `漫蛙请求失败(${last})，接口域名可能已更换，请在设置里修改「接口域名」`;
    };
    this.logger = {
      error: (msg) => {
        log("error", this.name, msg);
      },
      info: (msg) => {
        log("info", this.name, msg);
      },
      warn: (msg) => {
        log("warning", this.name, msg);
      },
    };
  }

  // explore page list
  explore = [
    {
      // title of the page.
      // title is used to identify the page, it should be unique
      title: this.name,

      /// multiPartPage or multiPageComicList or mixed
      type: "singlePageWithMultiPart",

      /**
       * load function
       * @param page {number | null} - page number, null for `singlePageWithMultiPart` type
       * @returns {{}}
       * - for `multiPartPage` type, return [{title: string, comics: Comic[], viewMore: PageJumpTarget}]
       * - for `multiPageComicList` type, for each page(1-based), return {comics: Comic[], maxPage: number}
       * - for `mixed` type, use param `page` as index. for each index(0-based), return {data: [], maxPage: number?}, data is an array contains Comic[] or {title: string, comics: Comic[], viewMore: string?}
       */
      load: async (page) => {
        let params = {
          page: 1,
          pageSize: 6,
          type: "",
          flag: false,
        };
        const url = `${this.api}/home`;
        const data = await this.fetchJson(url, { params }).then(
          (res) => res.data
        );
        let magnaList = {
          热门: data.comicList,
          最新完整版: data.gufengList,
          最新更新: data.xuanhuanList,
          热门收藏: data.xiaoyuanList,
        };
        const fixImageUrl = (u) => this.fixImageUrl(u);
        function parseComic(comic) {
          return new Comic({
            id: comic.id.toString(),
            title: comic.title,
            subTitle: comic.author,
            cover: fixImageUrl(comic.pic),
            tags: (comic.tags || "").split(",").filter((e) => e !== ""),
          });
        }
        let result = {};
        for (let key in magnaList) {
          result[key] = magnaList[key].map(parseComic);
        }
        return result;
      },
    },
  ];

  // categories
  category = {
    /// title of the category page, used to identify the page, it should be unique
    title: this.name,
    parts: [
      {
        // title of the part
        name: "类型",

        // fixed or random or dynamic
        // if random, need to provide `randomNumber` field, which indicates the number of comics to display at the same time
        // if dynamic, need to provide `loader` field, which indicates the function to load comics
        type: "fixed",

        // Remove this if type is dynamic
        categories: [
          "全部",
          "热血",
          "玄幻",
          "恋爱",
          "冒险",
          "古风",
          "都市",
          "穿越",
          "奇幻",
          "其他",
          "搞笑",
          "少男",
          "战斗",
          "重生",
          "逆袭",
          "爆笑",
          "少年",
          "后宫",
          "系统",
          "BL",
          "韩漫",
          "完整版",
          "19r",
          "台版",
        ],

        itemType: "category",
        categoryParams: [
          "",
          "热血",
          "玄幻",
          "恋爱",
          "冒险",
          "古风",
          "都市",
          "穿越",
          "奇幻",
          "其他",
          "搞笑",
          "少男",
          "战斗",
          "重生",
          "逆袭",
          "爆笑",
          "少年",
          "后宫",
          "系统",
          "BL",
          "韩漫",
          "完整版",
          "19r",
          "台版",
        ],
      },
    ],
    // enable ranking page
    enableRankingPage: false,
  };

  /// category comic loading related
  // 站点 API 的分类接口（POST /api/cate）已经 405，改抓网页版分类页。
  // 网页结构：#dataList section .item，分页信息在 totalPages: N
  categoryComics = {
    load: async (category, param, options, page) => {
      const pathMap = {
        "": "/cate",
        "热血": "/cate/hotblooded",
        "玄幻": "/cate/xuanhuan",
        "恋爱": "/cate/romance",
        "冒险": "/cate/adventure",
        "古风": "/cate/historical",
        "都市": "/cate/urban",
        "穿越": "/cate/transmigration",
        "奇幻": "/cate/fantasy",
        "搞笑": "/cate/comedy",
        "少男": "/cate/shounen",
        "战斗": "/cate/action",
        "重生": "/cate/rebirth",
        "逆袭": "/cate/counterattack",
        "爆笑": "/cate/hilarious",
        "少年": "/cate/youth",
        "系统": "/cate/system",
        BL: "/cate/bl",
        "韩漫": "/cate/manhwa",
        "完整版": "/cate/fullversion",
        "19r": "/cate/19plus",
        "台版": "/cate/taiwanver",
      };
      const path = pathMap[param] || "/cate";
      const status = options && options[0] !== undefined ? String(options[0]) : "2";
      const day = options && options[1] !== undefined ? String(options[1]) : "0";
      let qs = [`page=${page}`];
      if (status !== "2" && status !== "") qs.push(`status=${status}`);
      if (day !== "0" && day !== "") qs.push(`day=${day}`);
      const url = `https://${this.apiHost}${path}?${qs.join("&")}`;

      let res = null;
      let lastError = null;
      for (let host of ManWaBa.apiHostCandidates) {
        try {
          res = await Network.get(url.replace(`//${this.apiHost}/`, `//${host}/`), {
            "User-Agent": ManWaBa.webUserAgent,
          });
          if (res.status === 200 && String(res.body).indexOf("dataList") >= 0) {
            this._apiHost = host;
            break;
          }
          lastError = `状态码 ${res.status}`;
          res = null;
        } catch (e) {
          lastError = String(e);
        }
      }
      if (!res) {
        throw `漫蛙分类页加载失败(${lastError || "所有域名都不可用"})`;
      }

      const doc = new HtmlDocument(res.body);
      const comics = doc
        .querySelectorAll("#dataList section .item")
        .map((el) => {
          const link = el.querySelector("a");
          const href = (link && link.attributes && link.attributes["href"]) || "";
          const id = (href.match(/\/comic\/(\d+)/) || [])[1] || "";
          const coverEl = el.querySelector(".thumb_img");
          const cover =
            (coverEl && coverEl.attributes &&
              (coverEl.attributes["data-src"] || coverEl.attributes["src"])) ||
            "";
          const titleEl = el.querySelector(".title");
          const descEl = el.querySelector(".desc");
          let tags = [];
          const badgeEl = el.querySelector(".badge");
          if (badgeEl) {
            tags = badgeEl
              .querySelectorAll("span")
              .map((e) => e.text.trim())
              .filter((t) => t && t !== "暂无");
          }
          return new Comic({
            id: String(id),
            title: titleEl ? titleEl.text.trim() : "",
            cover: this.fixImageUrl(cover),
            tags: tags,
            description: descEl ? descEl.text.trim() : "",
          });
        })
        .filter((c) => c.id !== "");

      let maxPage = 1;
      const m = String(res.body).match(/totalPages:\s*(\d+)/);
      if (m) {
        maxPage = parseInt(m[1]);
      }
      doc.dispose();
      if (comics.length === 0) {
        throw "漫蛙分类页没有解析到漫画（站点可能改版）";
      }
      return { comics: comics, maxPage: maxPage };
    },
  };

  /// search related
  search = {
    /**
     * load search result
     * @param keyword {string}
     * @param options {string[]} - options from optionList
     * @param page {number}
     * @returns {Promise<{comics: Comic[], maxPage: number}>}
     */
    load: async (keyword, options, page) => {
      const pageSize = 20;
      let url = `${this.api}/search`;
      let params = {
        keyword,
        type: "mh",
        page,
        pageSize,
      };
      let data = await this.fetchJson(url, { params }).then((res) => res.data);
      let total = data.total;
      let comics = data.list.map((item) => {
        return new Comic({
          id: item.id.toString(),
          title: item.title,
          subTitle: item.author,
          cover: this.fixImageUrl(item.cover),
          tags: (item.tags || "").split(",").filter((e) => e !== ""),
          description: item.description,
          status: item.status == 0 ? "连载中" : "已完结",
        });
      });
      let maxPage = Math.ceil(total / pageSize);
      return {
        comics,
        maxPage,
      };
    },
  };

  /// single comic related
  comic = {
    /**
     * load comic info
     * @param id {string}
     * @returns {Promise<ComicDetails>}s
     */
    loadInfo: async (id) => {
      let url = `${this.api}/comic/${id}`;
      let data = await this.fetchJson(url, { payload: undefined }).then(
        (res) => res.data
      );
      let chapterId = data.id;
      let chapterApi = `${this.api}/comic/chapter`;
      let pageRes = await this.fetchJson(chapterApi, {
        params: { comicId: chapterId, page: 1, pageSize: 1 },
      });
      let total = (pageRes.pagination && pageRes.pagination.total) || 0;

      let chapterList = [];
      if (total > 0) {
        let chapterRes = await this.fetchJson(chapterApi, {
          params: { comicId: chapterId, page: 1, pageSize: total },
        });
        chapterList = chapterRes.data || [];
        // 单次请求可能有上限，按分页补齐
        let page = 2;
        while (chapterList.length < total && page <= 30) {
          let more = await this.fetchJson(chapterApi, {
            params: { comicId: chapterId, page, pageSize: 100 },
          });
          let list = more.data || [];
          if (list.length === 0) break;
          chapterList = chapterList.concat(list);
          page++;
        }
      }
      let chapters = new Map();
      chapterList.forEach((item) => {
        chapters.set(item.id.toString(), String(item.title));
      });
      const updateDate = new Date(data.editTime * 1000);

      return new ComicDetails({
        title: String(data.title),
        subTitle: String(data.author || ""),
        cover: this.fixImageUrl(data.cover),
        tags: {
          类型: (data.tags || "").split(",").filter((e) => e !== ""),
          状态: data.status == 0 ? "连载中" : "已完结",
        },
        chapters,
        description: data.intro,
        updateTime: data.editTime > 0 && Number.isFinite(updateDate.getTime())
          ? updateDate.toISOString().slice(0, 10)
          : undefined,
      });
    },
    /**
     * load images of a chapter
     * @param comicId {string}
     * @param epId {string?}
     * @returns {Promise<{images: string[]}>}
     */
    // 图片请求统一入口：修正域名 + 带 Referer（覆盖历史缓存/其他域名下的旧地址）
    // 注意：comic 是类字段，箭头函数里的 this 指向源实例，可直接用实例方法。
    onImageLoad: (imageKey, comicId, epId) => ({
      url: this.fixImageUrl(imageKey),
      headers: { referer: "https://manwaxu.cc/" },
      // 站点下发的图片是加密的，这里解密成真正的 JPEG / WebP（ArrayBuffer 进、ArrayBuffer 出）
      onResponse: (bytes) => this.decryptImageBytes(bytes),
    }),

    // 缩略图（列表/详情封面）单独走这个钩子，且必须是同步返回
    onThumbnailLoad: (imageKey) => ({
      url: this.fixImageUrl(imageKey),
      headers: { referer: "https://manwaxu.cc/" },
      onResponse: (bytes) => this.decryptImageBytes(bytes),
    }),

    loadEp: async (comicId, epId) => {
      let imgApi = `${this.api}/comic/image/${epId}`;
      // 服务端 pageSize 上限 100，且只认 snake_case 的 page_size（camel 会被忽略用默认 25）
      let pageSize = 100;
      let images = [];
      let page = 1;
      let totalPages = 1;
      do {
        let res = await this.fetchJson(imgApi, {
          params: {
            page: page,
            page_size: pageSize,
            imageSource: this.imageSource,
          },
        });
        let data = res.data || {};
        let list = data.images || [];
        let pagination = data.pagination || res.pagination || {};
        totalPages = pagination.total_pages || 1;
        for (let item of list) {
          let url = typeof item === "string" ? item : item.url;
          if (url) images.push(this.fixImageUrl(url));
        }
        page++;
      } while (page <= totalPages && page <= 20);

      if (images.length === 0) {
        throw "漫蛙: 该章节没有解析到图片（站点可能改版）";
      }
      return {
        images,
      };
    },
  };
}
