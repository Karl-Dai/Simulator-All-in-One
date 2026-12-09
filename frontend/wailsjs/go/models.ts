export namespace suite {
	
	export class LaunchResult {
	    id: string;
	    pid: number;
	    warning: string;
	
	    static createFrom(source: any = {}) {
	        return new LaunchResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.pid = source["pid"];
	        this.warning = source["warning"];
	    }
	}
	export class Preferences {
	    schemaVersion: number;
	    theme: string;
	    language: string;
	    favorites: string[];
	    recent: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new Preferences(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.schemaVersion = source["schemaVersion"];
	        this.theme = source["theme"];
	        this.language = source["language"];
	        this.favorites = source["favorites"];
	        this.recent = source["recent"];
	    }
	}
	export class RoleState {
	    id: string;
	    protocol: string;
	    name: string;
	    product: string;
	    version: string;
	    ready: boolean;
	    error: string;
	
	    static createFrom(source: any = {}) {
	        return new RoleState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.protocol = source["protocol"];
	        this.name = source["name"];
	        this.product = source["product"];
	        this.version = source["version"];
	        this.ready = source["ready"];
	        this.error = source["error"];
	    }
	}
	export class Snapshot {
	    version: string;
	    platform: string;
	    architecture: string;
	    roles: RoleState[];
	    preferences: Preferences;
	    warning: string;
	
	    static createFrom(source: any = {}) {
	        return new Snapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.platform = source["platform"];
	        this.architecture = source["architecture"];
	        this.roles = this.convertValues(source["roles"], RoleState);
	        this.preferences = this.convertValues(source["preferences"], Preferences);
	        this.warning = source["warning"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

