<?php
/**
 * Оформление стандартной формы входа WordPress. Своей формы нет.
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

add_action(
	'login_enqueue_scripts',
	static function (): void {
		[ $css, $ver ] = office_asset( 'login.css' );
		wp_enqueue_style( 'office-login', $css, array(), $ver );
	}
);

// Кнопка показа пароля: WordPress меняет только подпись, состояние для чтения с экрана добавляем сами.
add_action(
	'login_footer',
	static function (): void {
		wp_print_inline_script_tag(
			"(()=>{const b=document.querySelector('.wp-hide-pw'),i=document.getElementById('user_pass');if(!b||!i)return;" .
			"const s=()=>b.setAttribute('aria-pressed',i.type==='text'?'true':'false');s();" .
			"new MutationObserver(s).observe(i,{attributes:true,attributeFilter:['type']});})();"
		);
	}
);

add_filter( 'login_headerurl', static fn() => home_url( '/' ) );
add_filter( 'login_headertext', static fn() => get_bloginfo( 'name' ) );
add_filter( 'login_display_language_dropdown', '__return_false' );
add_filter( 'login_site_html_link', '__return_empty_string' );

// После входа без адреса возврата — на главную офиса, а не в консоль WordPress.
add_filter(
	'login_redirect',
	static function ( string $redirect_to, string $requested ): string {
		return '' === $requested ? home_url( '/' ) : $redirect_to;
	},
	10,
	2
);
